/**
 * Configuração central do ARENA STRIKE FPS.
 * Altere `ASSET_CONFIG` para substituir qualquer modelo procedural por arquivos .glb / .gltf.
 */

export const ASSET_CONFIG = {
  pistol: { useExternal: true, url: './assets/models/pistol.glb' },
  rifle: { useExternal: true, url: './assets/models/rifle.glb' },
  ak: { useExternal: true, url: './assets/models/ak.glb' },
  smg: { useExternal: true, url: './assets/models/smg.glb' },
  shotgun: { useExternal: true, url: './assets/models/shotgun.glb' },
  player: {
    // Operador tático militar (SWAT CC0 polido no Blender + 15 animações UAL1 CC0).
    // Rotação Y = PI alinha frente (+Z do GLB) com forward (-Z) do Three.js.
    useExternal: true,
    url: './assets/models/character.glb',
    scale: [1, 1, 1],
    position: [0, 0, 0],
    rotation: [0, Math.PI, 0],
    targetHeight: 1.85,
  },
  crate: {
    useExternal: false,
    url: './assets/models/crate.glb',
    scale: [1, 1, 1],
    position: [0, 0, 0],
    rotation: [0, 0, 0],
  },
  pillar: {
    useExternal: false,
    url: './assets/models/pillar.glb',
    scale: [1, 1, 1],
    position: [0, 0, 0],
    rotation: [0, 0, 0],
  },
};

export const AUDIO_CONFIG = {
  pistolShot: './assets/audio/pistol_shot.wav',
  rifleShot: './assets/audio/rifle_shot.wav',
  akShot: './assets/audio/ak_shot.wav',
  smgShot: './assets/audio/smg_shot.wav',
  shotgunShot: './assets/audio/shotgun_shot.wav',
  shellCasing: './assets/audio/shell_casing.wav',   // opcional: cápsula caindo no chão
  reload: './assets/audio/reload.wav',              // baixado (OpenGameArt CC0)
  hitmarker: './assets/audio/hitmarker.wav',        // baixado (WAV real)
  headshot: './assets/audio/headshot.wav',          // opcional: som dedicado de headshot
  footstepDirt: './assets/audio/footstep_dirt.ogg', // baixado (OpenGameArt CC0)
};

export const GAME_CONFIG = {
  arenaSize: 48, // 48m x 48m (-24 a +24)
  wallHeight: 5.5,
  player: {
    radius: 0.45,
    height: 1.85,
    eyeHeight: 1.60,
    crouchEyeHeight: 1.07,
    slideEyeHeight: 0.78,
    // Velocidade tática realista: corrida ~1.30x da caminhada (estilo CS / R6 / COD)
    walkSpeed: 7.2,
    sprintSpeed: 9.0,
    crouchSpeed: 4.3,
    adsSpeed: 4.8,
    slideSpeed: 12.2,
    slideDurationSec: 0.54,
    slideCooldownSec: 0.85,
    jumpSpeed: 8.6,
    gravity: 22.8,
    stepHeight: 0.55,
    maxHp: 100,
    leanOffset: 0.42,
    leanRoll: 0.16,
  },
  weapon: {
    magSize: 12,
    reserveAmmo: 48,
    fireRateMs: 165,
    reloadDurationMs: 1150,
    bodyDamage: 25,
    headDamage: 65,
    range: 140,
    adsFov: 56,
    adsSensMultiplier: 0.55,
    // Spread dinâmico (em radianos)
    spread: {
      base: 0.004,
      adsMultiplier: 0.16,
      crouchMultiplier: 0.62,
      moveAdd: 0.018,
      sprintAdd: 0.036,
      airAdd: 0.045,
      perShotAdd: 0.012,
      maxBloom: 0.055,
      decayPerSec: 0.085,
    },
    recoil: {
      pitchKick: 0.022,
      pitchMax: 0.16,
      yawRandom: 0.008,
    },
  },
  knife: {
    range: 2.35,
    damage: 55,
    backstabDamage: 100,
    swingCooldownMs: 480,
  },
  bots: {
    defaultCount: 4,
    respawnDelayMs: 3000,
    names: ['Vektor', 'Kobra', 'Nyx', 'Atlas', 'Zero', 'Pulse', 'Raven', 'Kilo'],
    difficulties: {
      easy: {
        label: 'Fácil',
        moveSpeed: 3.4,
        reactionMs: 900,
        fireIntervalMs: 1250,
        spread: 0.14,
        damage: 10,
        sightRange: 28,
      },
      medium: {
        label: 'Médio',
        moveSpeed: 4.6,
        reactionMs: 550,
        fireIntervalMs: 860,
        spread: 0.085,
        damage: 15,
        sightRange: 34,
      },
      hard: {
        label: 'Difícil',
        moveSpeed: 5.8,
        reactionMs: 310,
        fireIntervalMs: 580,
        spread: 0.045,
        damage: 20,
        sightRange: 40,
      },
    },
  },
};

// Bases fixas por time (usadas em TDM, Time com Bots e Modo Bomba)
export const TEAM_BASES = {
  blue: [
    { x: -3.2, y: 0, z: -20.2, yaw: Math.PI },
    { x: 0.0, y: 0, z: -20.2, yaw: Math.PI },
    { x: 3.2, y: 0, z: -20.2, yaw: Math.PI },
    { x: -6.2, y: 0, z: -20.2, yaw: Math.PI },
  ],
  red: [
    { x: -3.2, y: 0, z: 20.2, yaw: 0 },
    { x: 0.0, y: 0, z: 20.2, yaw: 0 },
    { x: 3.2, y: 0, z: 20.2, yaw: 0 },
    { x: 6.2, y: 0, z: 20.2, yaw: 0 },
  ],
};

export const TEAM_COLORS = {
  blue: '#2d68a6',
  red: '#b5392f',
};

// Pontos de spawn para modo FFA (Todos contra Todos) alinhados com server/server.js
export const SPAWN_POINTS = [
  { x: -18, y: 0, z: -18, yaw: -Math.PI * 0.75 },
  { x: 18, y: 0, z: 18, yaw: Math.PI * 0.25 },
  { x: 18, y: 0, z: -18, yaw: Math.PI * 0.75 },
  { x: -18, y: 0, z: 18, yaw: -Math.PI * 0.25 },
  { x: 0, y: 0, z: -20, yaw: Math.PI },
  { x: 0, y: 0, z: 20, yaw: 0 },
  { x: -20, y: 0, z: 0, yaw: -Math.PI * 0.5 },
  { x: 20, y: 0, z: 0, yaw: Math.PI * 0.5 },
];

// Waypoints táticos para patrulha dos bots na arena
export const BOT_WAYPOINTS = [
  { x: 0, y: 1.8, z: 0 },
  { x: -12, y: 0, z: -12 },
  { x: 12, y: 0, z: -12 },
  { x: 12, y: 0, z: 12 },
  { x: -12, y: 0, z: 12 },
  { x: -18, y: 0, z: 0 },
  { x: 18, y: 0, z: 0 },
  { x: 0, y: 0, z: -18 },
  { x: 0, y: 0, z: 18 },
  { x: -9, y: 0, z: 0 },
  { x: 9, y: 0, z: 0 },
  { x: 0, y: 0, z: -9 },
  { x: 0, y: 0, z: 9 },
];

// Pontos de bomba (Modo Search & Destroy / Plantar & Desarmar)
export const BOMB_SITES = {
  A: { id: 'A', x: -13.5, y: 0, z: -13.5, radius: 3.6, label: 'SITE A' },
  B: { id: 'B', x: 13.5, y: 0, z: 13.5, radius: 3.6, label: 'SITE B' },
};

// Pontos táticos de cobertura próximos a pilares e barreiras para bots
export const COVER_POINTS = [
  { x: -12, y: 0, z: -9.8 },
  { x: 12, y: 0, z: -9.8 },
  { x: -12, y: 0, z: 9.8 },
  { x: 12, y: 0, z: 9.8 },
  { x: -18.2, y: 0, z: 0 },
  { x: 18.2, y: 0, z: 0 },
  { x: 0, y: 0, z: -17.0 },
  { x: 0, y: 0, z: 17.0 },
  { x: -8.5, y: 0, z: -6.8 },
  { x: 8.5, y: 0, z: 6.8 },
  { x: -2.5, y: 1.8, z: -2.5 },
  { x: 2.5, y: 1.8, z: 2.5 },
];

export const GRAPHICS_PRESETS = {
  low: {
    shadows: 'off',
    pixelRatio: 0.75,
    antialias: false,
    fogDistance: 0.75,
    particles: false,
    fpsLimit: 0,
  },
  medium: {
    shadows: 'low',
    pixelRatio: 0.9,
    antialias: true,
    fogDistance: 0.95,
    particles: true,
    fpsLimit: 0,
  },
  high: {
    shadows: 'low',
    pixelRatio: 1.0,
    antialias: true,
    fogDistance: 1.2,
    particles: true,
    fpsLimit: 0,
  },
  ultra: {
    shadows: 'high',
    pixelRatio: 1.25,
    antialias: true,
    fogDistance: 1.65,
    particles: true,
    fpsLimit: 0,
  },
};

export const DEFAULT_SETTINGS = {
  nickname: 'Operador',
  language: 'pt-BR',
  sensitivity: 1.0,
  volume: 0.7,
  sfxVolume: 1.0,
  botCount: 4,
  botDifficulty: 'medium',
  serverUrl: '',
  preferredTeam: 'blue',
  mapId: 'arena',
  displayMode: 'windowed',
  resolution: '1280x720',
  graphicsPreset: 'high',
  graphics: { ...GRAPHICS_PRESETS.high },
  loadout: {
    primary: 'rifle',
    secondary: 'pistol',
    tactical: 'flash',
    skin: 'matte_black',
    crosshairColor: '#f6f2e8',
    crosshairSize: 1.0,
  },
};
