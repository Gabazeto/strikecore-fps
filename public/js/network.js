/**
 * Cliente Socket.io desacoplado.
 * Se o frontend for aberto sem o servidor Node.js (modo solo offline),
 * ele reporta disponibilidade = false sem quebrar a aplicação.
 */
export class NetworkClient {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;
    this.socket = null;
    this.connected = false;
    this.selfId = null;
    this.roomCode = null;
    this.pingMs = 0;
    this.lastSendAt = 0;
    this.pingTimer = null;
  }

  isAvailable() {
    return typeof window.io === 'function';
  }

  connect(serverUrl = '') {
    if (!this.isAvailable()) {
      this.callbacks.onStatus?.('offline', 'Servidor Node.js não detectado (use Modo Sozinho)');
      return false;
    }

    const targetUrl = String(serverUrl || '').trim();
    if (this.socket && this.currentUrl === targetUrl) {
      if (!this.socket.connected) this.socket.connect();
      return true;
    }

    if (this.socket) {
      this.socket.disconnect();
      this.socket.removeAllListeners();
      this.socket = null;
    }

    this.currentUrl = targetUrl;
    const opts = {
      transports: ['websocket', 'polling'],
      reconnectionAttempts: 5,
    };
    this.socket = targetUrl ? window.io(targetUrl, opts) : window.io(opts);

    this.socket.on('connect', () => {
      this.connected = true;
      this.callbacks.onStatus?.('online', 'Conectado ao servidor');
      this.socket.emit('rooms:request');
      this._startPingLoop();
    });

    this.socket.on('disconnect', () => {
      this.connected = false;
      this.roomCode = null;
      this.callbacks.onStatus?.('offline', 'Desconectado do servidor');
      this._stopPingLoop();
    });

    this.socket.on('connect_error', () => {
      this.connected = false;
      this.callbacks.onStatus?.('offline', 'Não foi possível conectar ao servidor');
    });

    this.socket.on('rooms:list', (rooms) => {
      this.callbacks.onRoomsList?.(rooms);
    });

    this.socket.on('room:joined', (data) => {
      this.selfId = data.selfId;
      this.roomCode = data.code;
      this.callbacks.onRoomJoined?.(data);
    });

    this.socket.on('room:error', (data) => {
      this.callbacks.onRoomError?.(data.message || 'Erro ao entrar na sala.');
    });

    this.socket.on('player:joined', (player) => {
      this.callbacks.onPlayerJoined?.(player);
    });

    this.socket.on('player:left', (info) => {
      this.callbacks.onPlayerLeft?.(info);
    });

    this.socket.on('players:update', (players) => {
      this.callbacks.onPlayersUpdate?.(players);
    });

    this.socket.on('player:shot', (data) => {
      this.callbacks.onPlayerShot?.(data);
    });

    this.socket.on('player:hit', (data) => {
      this.callbacks.onPlayerHit?.(data);
    });

    this.socket.on('player:killed', (data) => {
      this.callbacks.onPlayerKilled?.(data);
    });

    this.socket.on('player:respawned', (data) => {
      this.callbacks.onPlayerRespawned?.(data);
    });

    this.socket.on('ping:pong', (ts) => {
      this.pingMs = Math.max(0, Math.round(performance.now() - ts));
      this.callbacks.onPing?.(this.pingMs);
    });

    return true;
  }

  _startPingLoop() {
    this._stopPingLoop();
    this.pingTimer = setInterval(() => {
      if (this.socket && this.connected) {
        this.socket.emit('ping:check', performance.now());
      }
    }, 2500);
  }

  _stopPingLoop() {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  requestRooms() {
    this.socket?.emit('rooms:request');
  }

  createRoom(name, mode = 'ffa', team = null) {
    this.socket?.emit('room:create', { name, mode, team });
  }

  joinRoom(code, name, team = null) {
    this.socket?.emit('room:join', { code, name, team });
  }

  autoJoin(name, mode = 'ffa', team = null) {
    this.socket?.emit('room:auto', { name, mode, team });
  }

  leaveRoom() {
    this.roomCode = null;
    this.socket?.emit('room:leave');
  }

  sendPlayerState(state) {
    if (!this.socket || !this.connected || !this.roomCode) return;
    const now = performance.now();
    // Envia no máximo ~25 vezes por segundo
    if (now - this.lastSendAt < 40) return;
    this.lastSendAt = now;
    this.socket.emit('player:update', state);
  }

  sendShoot(payload) {
    if (!this.socket || !this.connected || !this.roomCode) return;
    this.socket.emit('player:shoot', payload);
  }

  requestRespawn() {
    if (!this.socket || !this.connected || !this.roomCode) return;
    this.socket.emit('player:respawn');
  }
}
