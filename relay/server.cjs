const http = require('node:http');
const {randomInt} = require('node:crypto');
const {Server} = require('socket.io');
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const outgoing = new Set(['room:joined','room:error','player:joined','player:deployed','player:left','player:shot',
  'players:update','grenade:flight','player:hit','player:killed','bomb:state','player:respawned','ping:pong']);
const incoming = ['room:join','room:deploy','player:update','player:shoot','grenade:throw','player:respawn','ping:check'];

function createRelay(){
  const sessions=new Map();
  const server=http.createServer((req,res)=>{
    if(req.url!=='/health') return res.writeHead(404).end();
    res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({service:'strikecore-relay',protocol:1}));
  });
  const io=new Server(server,{serveClient:false,transports:['websocket'],maxHttpBufferSize:192*1024});
  io.of('/host').on('connection',host=>{
    if(sessions.size>=256) return host.disconnect(true);
    let code;
    do { code=Array.from({length:8},()=>alphabet[randomInt(alphabet.length)]).join(''); }
    while(sessions.has(code));
    const guests=new Map();
    const session={host,guests,open:false};
    sessions.set(code,session);
    host.on('publish',()=>{session.open=true;});
    host.on('out',(id,event,value)=>{
      if(!outgoing.has(event)) return;
      const guest=guests.get(id);
      if(!guest) return;
      if(event==='room:joined') {
        guest.data.joined=true;
        value={...value,code};
      }
      if(event==='players:update') guest.volatile.emit(event,value);
      else guest.emit(event,value);
    });
    host.on('drop',id=>guests.get(id)?.disconnect(true));
    host.on('disconnect',()=>{
      sessions.delete(code);
      for(const guest of guests.values()) guest.disconnect(true);
    });
    host.emit('reserved',code);
  });
  const visitors=io.of('/guest');
  visitors.use((socket,next)=>{
    const room=sessions.get(socket.handshake.auth?.code);
    if(!room?.open) return next(new Error('Sala inexistente ou encerrada.'));
    if(room.guests.size>=9) return next(new Error('Sala cheia.'));
    socket.data.session=room;
    next();
  });
  visitors.on('connection',guest=>{
    const {host,guests}=guest.data.session;
    if(!host.connected || guests.size>=9) return guest.disconnect(true);
    guests.set(guest.id,guest);
    const expiry=setTimeout(()=>{if(!guest.data.joined) guest.disconnect(true);},15000);
    let start=Date.now(),count=0,joining=false;
    guest.on('disconnect',()=>{
      clearTimeout(expiry);
      guests.delete(guest.id);
      host.emit('left',guest.id);
    });
    for(const event of incoming) guest.on(event,(data,ack)=>{
      if(Date.now()-start>=1000){start=Date.now();count=0;}
      if(++count>120) return guest.disconnect(true);
      if(event==='room:join'){
        if(joining) return;
        joining=true;
        data={name:String(data?.name||'').slice(0,16)};
      } else if(!guest.data.joined) return;
      if(event==='ping:check'){
        if(!Number.isFinite(data)) return;
      } else if(event==='player:respawn') data={};
      else if(!data || typeof data!=='object' || Array.isArray(data)) return;
      if(event==='room:deploy'||event==='grenade:throw'){
        if(typeof ack!=='function') return;
        host.timeout(4500).emit('in',guest.id,event,data,(err,response)=>{
          ack(err?(event==='room:deploy'?{error:'Anfitrião sem resposta.'}:false):response);
        });
      } else host.emit('in',guest.id,event,data);
    });
  });
  return {server,io};
}
module.exports={createRelay};
if(require.main===module) createRelay().server.listen(Number(process.env.PORT||3010),'0.0.0.0');
