const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');

const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const MAX_PLAYERS_PER_ROOM = 10; // Suporta 5x5 completo
const MAX_HP = 100;
const BODY_DAMAGE = 25;
const HEAD_DAMAGE = 65;
const RESPAWN_DELAY_MS = 2500;
const SHOOT_COOLDOWN_MS = 135;

// Pontos de spawn simétricos alinhados com public/js/config.js
const SPAWN_POINTS = [
  { x: -18, y: 0, z: -18, yaw: -Math.PI * 0.75 },
  { x: 18, y: 0, z: 18, yaw: Math.PI * 0.25 },
  { x: 18, y: 0, z: -18, yaw: Math.PI * 0.75 },
  { x: -18, y: 0, z: 18, yaw: -Math.PI * 0.25 },
  { x: 0, y: 0, z: -20, yaw: Math.PI },
  { x: 0, y: 0, z: 20, yaw: 0 },
  { x: -20, y: 0, z: 0, yaw: -Math.PI * 0.5 },
  { x: 20, y: 0, z: 0, yaw: Math.PI * 0.5 },
];

const PLAYER_COLORS = [
  '#b84a39', // terracota
  '#3e6685', // azul fosco
  '#c28836', // âmbar queimado
  '#55704a', // verde oliva
  '#7d543e', // marrom quente
  '#9e4b52', // vinho fosco
  '#4d6f73', // ardósia
  '#a67c37', // ocre
];

const TEAM_COLORS = {
  blue: '#2d68a6',
  red: '#b5392f',
};

// Bases fixas opostas para modos em time (5x5 TDM / Bomba)
const TEAM_BASES = {
  blue: [
    { x: -3.2, y: 0, z: -20.2, yaw: Math.PI },
    { x: 0.0, y: 0, z: -20.2, yaw: Math.PI },
    { x: 3.2, y: 0, z: -20.2, yaw: Math.PI },
    { x: -6.2, y: 0, z: -20.2, yaw: Math.PI },
    { x: 6.2, y: 0, z: -20.2, yaw: Math.PI },
  ],
  red: [
    { x: -3.2, y: 0, z: 20.2, yaw: 0 },
    { x: 0.0, y: 0, z: 20.2, yaw: 0 },
    { x: 3.2, y: 0, z: 20.2, yaw: 0 },
    { x: -6.2, y: 0, z: 20.2, yaw: 0 },
    { x: 6.2, y: 0, z: 20.2, yaw: 0 },
  ],
};

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
  },
});

// Libera CORS também nas rotas HTTP (Electron / Web / Túnel externo)
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// Serve os arquivos do frontend
app.use(express.static(path.join(__dirname, '..', 'public')));

app.get('/health', (_req, res) => {
  res.json({ ok: true, rooms: rooms.size });
});

/**
 * Estrutura de salas em memória:
 * Map<roomCode, { code, createdAt, players: Map<socketId, PlayerState> }>
 */
const rooms = new Map();

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  do {
    code = '';
    for (let i = 0; i < 5; i++) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
  } while (rooms.has(code));
  return code;
}

function sanitizeName(name) {
  const clean = String(name || 'Operador')
    .replace(/[<>]/g, '')
    .trim()
    .slice(0, 16);
  return clean || 'Operador';
}

function pickSpawnPoint(room, team = 'none') {
  // Nos modos de equipe (TDM / Bomba), nasce sempre na base fixa do próprio time
  if (room.mode !== 'ffa' && (team === 'blue' || team === 'red')) {
    const slots = TEAM_BASES[team];
    const idx = room.players.size % slots.length;
    return slots[idx];
  }

  const players = Array.from(room.players.values()).filter((p) => p.alive);
  if (players.length === 0) {
    return SPAWN_POINTS[Math.floor(Math.random() * SPAWN_POINTS.length)];
  }
  // No FFA, escolhe o spawn mais distante dos outros jogadores vivos
  let best = SPAWN_POINTS[0];
  let bestScore = -Infinity;
  for (const sp of SPAWN_POINTS) {
    let minDist = Infinity;
    for (const p of players) {
      const dx = p.x - sp.x;
      const dz = p.z - sp.z;
      const d = Math.hypot(dx, dz);
      if (d < minDist) minDist = d;
    }
    const score = minDist + Math.random() * 4;
    if (score > bestScore) {
      bestScore = score;
      best = sp;
    }
  }
  return best;
}

function pickColor(room) {
  const used = new Set(Array.from(room.players.values()).map((p) => p.color));
  for (const c of PLAYER_COLORS) {
    if (!used.has(c)) return c;
  }
  return PLAYER_COLORS[Math.floor(Math.random() * PLAYER_COLORS.length)];
}

function serializeRoomList() {
  const list = [];
  for (const room of rooms.values()) {
    list.push({
      code: room.code,
      mode: room.mode || 'ffa',
      players: room.players.size,
      maxPlayers: MAX_PLAYERS_PER_ROOM,
      isOpen: room.players.size < MAX_PLAYERS_PER_ROOM,
    });
  }
  return list.sort((a, b) => b.players - a.players || b.createdAt - a.createdAt);
}

function broadcastRoomList() {
  io.emit('rooms:list', serializeRoomList());
}

function serializePlayer(p) {
  return {
    id: p.id,
    name: p.name,
    team: p.team || 'none',
    x: Number(p.x.toFixed(3)),
    y: Number(p.y.toFixed(3)),
    z: Number(p.z.toFixed(3)),
    yaw: Number(p.yaw.toFixed(3)),
    pitch: Number(p.pitch.toFixed(3)),
    hp: p.hp,
    maxHp: MAX_HP,
    kills: p.kills,
    deaths: p.deaths,
    alive: p.alive,
    color: p.color,
    crouching: p.crouching,
    sliding: Boolean(p.sliding),
    weapon: p.weapon || 'rifle',
    skin: p.skin || 'matte_black',
    moving: p.moving,
  };
}

function getRoomPlayersPayload(room) {
  return Array.from(room.players.values()).map(serializePlayer);
}

function leaveCurrentRoom(socket) {
  const roomCode = socket.data.roomCode;
  if (!roomCode) return;

  const room = rooms.get(roomCode);
  socket.leave(roomCode);
  socket.data.roomCode = null;

  if (!room) return;
  const leavingPlayer = room.players.get(socket.id);
  if (leavingPlayer && leavingPlayer.respawnTimer) {
    clearTimeout(leavingPlayer.respawnTimer);
  }
  room.players.delete(socket.id);

  if (leavingPlayer) {
    io.to(roomCode).emit('player:left', {
      id: socket.id,
      name: leavingPlayer.name,
    });
  }

  if (room.players.size === 0) {
    rooms.delete(roomCode);
  }
  broadcastRoomList();
}

function assignTeam(room, preferredTeam) {
  if (room.mode === 'ffa') return 'none';
  if (preferredTeam === 'blue' || preferredTeam === 'red') {
    const blues = Array.from(room.players.values()).filter((p) => p.team === 'blue').length;
    const reds = Array.from(room.players.values()).filter((p) => p.team === 'red').length;
    if (preferredTeam === 'blue' && blues <= reds + 1) return 'blue';
    if (preferredTeam === 'red' && reds <= blues + 1) return 'red';
  }
  const blues = Array.from(room.players.values()).filter((p) => p.team === 'blue').length;
  const reds = Array.from(room.players.values()).filter((p) => p.team === 'red').length;
  return blues <= reds ? 'blue' : 'red';
}

function joinRoom(socket, room, rawName, preferredTeam = null) {
  leaveCurrentRoom(socket);

  if (room.players.size >= MAX_PLAYERS_PER_ROOM) {
    socket.emit('room:error', { message: 'Sala cheia (máximo 8 jogadores).' });
    return;
  }

  const team = assignTeam(room, preferredTeam);
  const spawn = pickSpawnPoint(room, team);
  const player = {
    id: socket.id,
    name: sanitizeName(rawName),
    team,
    x: spawn.x,
    y: spawn.y,
    z: spawn.z,
    yaw: spawn.yaw,
    pitch: 0,
    hp: MAX_HP,
    kills: 0,
    deaths: 0,
    alive: true,
    color: team === 'none' ? pickColor(room) : TEAM_COLORS[team],
    crouching: false,
    sliding: false,
    weapon: 'rifle',
    skin: 'matte_black',
    moving: false,
    lastShootAt: 0,
    respawnTimer: null,
  };

  room.players.set(socket.id, player);
  socket.data.roomCode = room.code;
  socket.join(room.code);

  socket.emit('room:joined', {
    code: room.code,
    mode: room.mode || 'ffa',
    team,
    selfId: socket.id,
    spawn,
    players: getRoomPlayersPayload(room),
    maxPlayers: MAX_PLAYERS_PER_ROOM,
  });

  socket.to(room.code).emit('player:joined', serializePlayer(player));
  broadcastRoomList();
}

io.on('connection', (socket) => {
  socket.emit('rooms:list', serializeRoomList());

  socket.on('rooms:request', () => {
    socket.emit('rooms:list', serializeRoomList());
  });

  socket.on('room:create', (payload = {}) => {
    const code = generateRoomCode();
    const mode = ['ffa', 'tdm', 'bomb'].includes(payload.mode) ? payload.mode : 'ffa';
    const room = {
      code,
      mode,
      createdAt: Date.now(),
      players: new Map(),
      teamScores: { blue: 0, red: 0 },
    };
    rooms.set(code, room);
    joinRoom(socket, room, payload.name, payload.team);
  });

  socket.on('room:join', (payload = {}) => {
    const code = String(payload.code || '').trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) {
      socket.emit('room:error', { message: `Sala "${code}" não encontrada.` });
      return;
    }
    joinRoom(socket, room, payload.name, payload.team);
  });

  socket.on('room:auto', (payload = {}) => {
    const desiredMode = ['ffa', 'tdm', 'bomb'].includes(payload.mode) ? payload.mode : 'ffa';
    let targetRoom = null;
    for (const room of rooms.values()) {
      if (room.players.size < MAX_PLAYERS_PER_ROOM && room.mode === desiredMode) {
        if (!targetRoom || room.players.size > targetRoom.players.size) {
          targetRoom = room;
        }
      }
    }
    if (!targetRoom) {
      const code = generateRoomCode();
      targetRoom = {
        code,
        mode: desiredMode,
        createdAt: Date.now(),
        players: new Map(),
        teamScores: { blue: 0, red: 0 },
      };
      rooms.set(code, targetRoom);
    }
    joinRoom(socket, targetRoom, payload.name, payload.team);
  });

  socket.on('room:leave', () => {
    leaveCurrentRoom(socket);
  });

  socket.on('player:update', (state) => {
    const roomCode = socket.data.roomCode;
    if (!roomCode) return;
    const room = rooms.get(roomCode);
    if (!room) return;
    const p = room.players.get(socket.id);
    if (!p || !p.alive) return;

    // Clamping básico para evitar valores inválidos
    const x = Number(state?.x);
    const y = Number(state?.y);
    const z = Number(state?.z);
    const yaw = Number(state?.yaw);
    const pitch = Number(state?.pitch);

    if (Number.isFinite(x)) p.x = Math.max(-23.5, Math.min(23.5, x));
    if (Number.isFinite(y)) p.y = Math.max(0, Math.min(10, y));
    if (Number.isFinite(z)) p.z = Math.max(-23.5, Math.min(23.5, z));
    if (Number.isFinite(yaw)) p.yaw = yaw;
    if (Number.isFinite(pitch)) p.pitch = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, pitch));
    p.moving = Boolean(state?.moving);
    p.crouching = Boolean(state?.crouching);
    p.sliding = Boolean(state?.sliding);
    if (['rifle', 'ak', 'smg', 'shotgun', 'sniper', 'pistol', 'knife'].includes(state?.weapon)) {
      p.weapon = state.weapon;
    }
    if (['matte_black', 'desert', 'tactical_green', 'crimson_red', 'cobalt_blue'].includes(state?.skin)) {
      p.skin = state.skin;
    }
  });

  socket.on('player:shoot', (payload = {}) => {
    const roomCode = socket.data.roomCode;
    if (!roomCode) return;
    const room = rooms.get(roomCode);
    if (!room) return;
    const shooter = room.players.get(socket.id);
    if (!shooter || !shooter.alive) return;

    const now = Date.now();
    if (now - shooter.lastShootAt < 55) return;
    shooter.lastShootAt = now;

    // Propaga efeito visual/sonoro do tiro para outros jogadores
    socket.to(roomCode).emit('player:shot', {
      id: socket.id,
      origin: payload.origin,
      endPoint: payload.endPoint,
      weaponId: payload.weaponId || shooter.weapon || 'rifle',
    });

    // Validação simples de acerto
    const targetId = payload.hitPlayerId;
    if (!targetId || targetId === socket.id) return;

    const target = room.players.get(targetId);
    if (!target || !target.alive) return;

    // Bloqueia fogo amigo em modos de time (TDM / Bomba)
    if (room.mode !== 'ffa' && shooter.team === target.team) return;

    // Dano de facada (curta distância) ou tiro com dano validado por arma
    const isKnife = Boolean(payload.isKnife);
    const isBackstab = Boolean(payload.isBackstab);
    const isHeadshot = !isKnife && Boolean(payload.isHeadshot);
    const reqDmg = Number(payload.damage);
    const damage = isKnife
      ? isBackstab
        ? 100
        : 55
      : Number.isFinite(reqDmg) && reqDmg > 0
      ? Math.min(115, Math.round(reqDmg))
      : isHeadshot
      ? HEAD_DAMAGE
      : BODY_DAMAGE;
    target.hp = Math.max(0, target.hp - damage);

    io.to(roomCode).emit('player:hit', {
      attackerId: socket.id,
      targetId: target.id,
      damage,
      isHeadshot,
      remainingHp: target.hp,
      hitPoint: payload.endPoint,
    });

    if (target.hp === 0) {
      target.alive = false;
      target.deaths += 1;
      shooter.kills += 1;

      io.to(roomCode).emit('player:killed', {
        killerId: shooter.id,
        killerName: shooter.name,
        victimId: target.id,
        victimName: target.name,
        isHeadshot,
        respawnDelayMs: RESPAWN_DELAY_MS,
        killerKills: shooter.kills,
        victimDeaths: target.deaths,
      });
    }
  });

  socket.on('player:respawn', () => {
    const roomCode = socket.data.roomCode;
    if (!roomCode) return;
    const room = rooms.get(roomCode);
    if (!room) return;
    const p = room.players.get(socket.id);
    if (!p || p.alive) return;

    const spawn = pickSpawnPoint(room, p.team);
    p.x = spawn.x;
    p.y = spawn.y;
    p.z = spawn.z;
    p.yaw = spawn.yaw;
    p.pitch = 0;
    p.hp = MAX_HP;
    p.alive = true;

    io.to(roomCode).emit('player:respawned', {
      player: serializePlayer(p),
      spawn,
    });
  });

  socket.on('ping:check', (ts) => {
    socket.emit('ping:pong', ts);
  });

  socket.on('disconnect', () => {
    leaveCurrentRoom(socket);
  });
});

// Broadcast periódico compacto do estado de cada sala (20 Hz)
setInterval(() => {
  for (const room of rooms.values()) {
    if (room.players.size === 0) continue;
    io.to(room.code).emit('players:update', getRoomPlayersPayload(room));
  }
}, 50);

server.listen(PORT, HOST, () => {
  console.log(`\n🚀 Arena Strike FPS Server rodando em http://${HOST}:${PORT} (local: http://localhost:${PORT})\n`);
});
