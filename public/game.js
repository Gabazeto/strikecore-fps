import * as THREE from 'three';
import {
  GAME_CONFIG,
  SPAWN_POINTS,
  TEAM_BASES,
  TEAM_COLORS,
  BOT_WAYPOINTS,
  BOMB_SITES,
  DEFAULT_SETTINGS,
  GRAPHICS_PRESETS,
} from './js/config.js';
import { AssetLoader } from './js/assetLoader.js';
import { SoundEngine } from './js/audio.js';
import { buildArena } from './js/map.js';
import { MAPS_CATALOG, buildWarzoneMap, buildBuildingMap } from './js/mapsExtra.js';
import { FirstPersonWeapon } from './js/weapon.js';
import { PlayerController } from './js/player.js';
import { CharacterEntity } from './js/entities.js';
import { BotAIController } from './js/botAI.js';
import { NetworkClient } from './js/network.js';
import {
  WEAPONS,
  GRENADES,
  WEAPON_SKINS,
  CLASS_PRESETS,
  DEFAULT_LOADOUT,
  CROSSHAIR_COLORS,
} from './js/weaponsData.js';
import { GrenadeSystem } from './js/grenades.js';
import { createWarmSkyEnvironment } from './js/pbrTextures.js';
import { SUN_POSITION, WorldEffects } from './js/visualEffects.js';
import { getWeaponThumbnails } from './js/weaponThumbnails.js';
import { UIStateManager } from './js/uiStateManager.js';

const STORAGE_KEY = 'arena_strike_settings_v1';

class ArenaStrikeGame {
  constructor() {
    this.canvas = document.getElementById('game-canvas');
    this.settings = this._loadSettings();

    // Renderer WebGL (lê Antialiasing salvo no localStorage)
    const initialGfx = this.settings.graphics || GRAPHICS_PRESETS.high;
    this.initialAntialias = initialGfx.antialias !== false;
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: this.initialAntialias,
      powerPreference: 'high-performance',
      precision: 'mediump',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, Math.min(1.25, Number(initialGfx.pixelRatio || 1.0))));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = initialGfx.shadows !== 'off';
    // Sombras estáticas + BasicShadowMap: muito mais leve que PCFShadowMap
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.shadowMap.type = THREE.BasicShadowMap;
    this._shadowFrameCounter = 0;
    this._appliedDisplayMode = 'windowed';
    this._appliedResolution = '1280x720';
    this.renderer.autoClear = false;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this._lastFrameMs = 0;
    this.particlesEnabled = initialGfx.particles !== false;

    this.scene = new THREE.Scene();
    const sky = createWarmSkyEnvironment(this.renderer, SUN_POSITION.clone().normalize());
    this.scene.background = sky.background;
    this._envMap = sky.environment;
    // IBL environment só no preset ULTRA (corta custo pesado de shader PBR em GPUs integradas)
    this.scene.environment = this.settings.graphicsPreset === 'ultra' ? this._envMap : null;
    this.scene.environmentIntensity = 0.52;
    this.worldEffects = new WorldEffects(this.renderer);
    this.camera = new THREE.PerspectiveCamera(74, window.innerWidth / window.innerHeight, 0.1, 180);

    // Módulos centrais
    this.assetLoader = new AssetLoader();
    this.sound = new SoundEngine(this.settings.volume, this.settings.sfxVolume ?? 1.0);
    this.arena = null;
    this.weapon = null;
    this.player = null;
    this.network = null;

    // Estado da aplicação
    this.state = 'menu'; // 'menu' | 'playing' | 'paused' | 'dead'
    this.mode = null;    // 'solo' | 'multiplayer'
    this.gameMode = 'ffa'; // 'ffa' | 'team-bots' | 'tdm' | 'bomb'
    this.playerTeam = 'none'; // 'none' | 'blue' | 'red'
    this.teamScores = { blue: 0, red: 0 };
    this.matchTimer = 300; // 5:00 para FFA / TDM / Team com Bots
    this.roundTimer = 90;
    this.roundEnded = false;
    this.roundEndDelay = 0;
    this.bombPlanted = false;
    this.bombPos = null;
    this.bombTimer = 35;
    this.bombBeepCooldown = 1.0;
    this.bombBlink = false;
    this.bombActionProgress = 0; // 0..1 enquanto segura X
    this.botAI = null;

    this.hp = GAME_CONFIG.player.maxHp;
    this.kills = 0;
    this.deaths = 0;
    this.lastDamageOverlay = 0;
    this.damageIndicatorTimer = 0;
    this.damageIndicatorAngle = 0;
    this.hitmarkerTimer = 0;
    this.respawnTimer = null;
    this.respawnCountdown = 0;
    this.menuCamera = new THREE.PerspectiveCamera(38, this.camera.aspect, 0.1, 180);
    this.menuCamera.position.set(0, 2.86, 4.15);
    this.menuCamera.lookAt(0, 2.70, 0.35);
    this.menuIdleTime = 0;
    this.menuSelectedMode = 'ffa';
    this.isPointerLocked = false;
    this.scoreboardOpen = false;
    this.activeSettingsOpener = null;

    // Entidades e efeitos
    this.bots = new Map();           // id -> bot state + CharacterEntity
    this.remotePlayers = new Map();  // id -> player info + CharacterEntity
    this.tracers = [];
    this.particles = [];
    this.freeTracers = Array.from({ length: 48 }, () => {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3).setUsage(THREE.DynamicDrawUsage));
      const mesh = new THREE.Line(geometry, new THREE.LineBasicMaterial({ transparent: true }));
      mesh.frustumCulled = false;
      return { mesh, life: 0, maxLife: 0.075 };
    });
    const dustShape = new THREE.DodecahedronGeometry(1, 0);
    const sparkShape = new THREE.BoxGeometry(0.055, 0.055, 0.055);
    this.freeParticles = Array.from({ length: 144 }, (_, index) => {
      const grow = index < 72;
      const mesh = new THREE.Mesh(grow ? dustShape : sparkShape,
        new THREE.MeshBasicMaterial({ transparent: true, depthWrite: !grow }));
      return { mesh, vel: new THREE.Vector3(), life: 0, grow, maxLife: grow ? 0.7 : 0.44, baseOpacity: grow ? 0.52 : 1 };
    });
    this.freeDust = this.freeParticles.splice(0, 72);
    this.grenades = null;
    this.fragCount = 1;
    this.tacticalCount = 1;
    this.flashOverlayAlpha = 0;
    this.mouseDownLeft = false;
    this.footDustTimer = 0;
    this.pendingWeapon = null;
    this.quickWeaponOpen = false;
    this.prematchContext = null;
    this.prematchSelectedWeapon = this.settings.loadout?.primary || 'rifle';
    this.prematchSelectedTeam = this.settings.preferredTeam || 'blue';
    this.entityHistory = new Map();
    this.historyRecordTimer = 0;
    this.killcam = {
      active: false,
      timer: 0,
      totalSec: 5.0,
      elapsed: 0,
      killerId: null,
      killerName: '',
      killerWeapon: '',
      history: [],
      fallbackPos: null,
    };
    this.raycaster = new THREE.Raycaster();
    this.clock = new THREE.Clock();

    this._cacheUI();
    this._initUIManager();
    this._applySettingsToUI();
    this._bindUIEvents();
    this._bindGameInput();
    this._init();
  }

  _cacheUI() {
    this.ui = {
      mainMenu: document.getElementById('main-menu'),
      soloMenu: document.getElementById('solo-menu'),
      mpMenu: document.getElementById('mp-menu'),
      newsScreen: document.getElementById('news-screen'),
      newsVersionBadge: document.getElementById('news-version-badge'),
      hud: document.getElementById('hud'),
      mpModal: document.getElementById('mp-modal'),
      settingsModal: document.getElementById('settings-modal'),
      pauseMenu: document.getElementById('pause-menu'),
      deathScreen: document.getElementById('death-screen'),
      scoreboard: document.getElementById('scoreboard'),
      damageOverlay: document.getElementById('damage-overlay'),
      flashOverlay: document.getElementById('flash-overlay'),
      sniperScopeOverlay: document.getElementById('sniper-scope-overlay'),
      scopeZoomTag: document.getElementById('scope-zoom-tag'),
      killcamBar: document.getElementById('killcam-bar'),
      kcKiller: document.getElementById('kc-killer'),
      kcWeapon: document.getElementById('kc-weapon'),
      kcCountdown: document.getElementById('kc-countdown'),
      pendingWeaponBadge: document.getElementById('pending-weapon-badge'),
      pendingWeaponName: document.getElementById('pending-weapon-name'),
      prematchModal: document.getElementById('prematch-modal'),
      prematchTitle: document.getElementById('prematch-title'),
      prematchTeamSection: document.getElementById('prematch-team-section'),
      prematchBlueCount: document.getElementById('prematch-blue-count'),
      prematchRedCount: document.getElementById('prematch-red-count'),
      btnPickBlue: document.getElementById('btn-pick-blue'),
      btnPickRed: document.getElementById('btn-pick-red'),
      prematchWeaponGrid: document.getElementById('prematch-weapon-grid'),
      quickWeaponModal: document.getElementById('quick-weapon-modal'),
      quickWeaponGrid: document.getElementById('quick-weapon-grid'),
      toast: document.getElementById('toast'),
      loadoutModal: document.getElementById('loadout-modal'),
      menuLoadoutBadge: document.getElementById('menu-loadout-badge'),
      classPresetsGrid: document.getElementById('class-presets-grid'),
      selectPrimary: document.getElementById('select-primary'),
      selectTactical: document.getElementById('select-tactical'),
      skinSwatches: document.getElementById('skin-swatches'),
      chColorSwatches: document.getElementById('crosshair-color-swatches'),
      inputChSize: document.getElementById('input-ch-size'),
      chSizeValue: document.getElementById('ch-size-value'),
      chPreview: document.getElementById('ch-preview'),
      hudWeaponName: document.getElementById('hud-weapon-name'),
      slotPrimary: document.getElementById('slot-primary'),
      slotPrimaryLabel: document.getElementById('slot-primary-label'),
      slotSecondary: document.getElementById('slot-secondary'),
      slotSecondaryLabel: document.getElementById('slot-secondary-label'),
      slotKnife: document.getElementById('slot-knife'),
      slotFrag: document.getElementById('slot-frag'),
      hudFragCount: document.getElementById('hud-frag-count'),
      slotTactical: document.getElementById('slot-tactical'),
      slotTacticalLabel: document.getElementById('slot-tactical-label'),
      hudTacticalCount: document.getElementById('hud-tactical-count'),

      // Launcher / Auto-Updater
      launcherScreen: document.getElementById('launcher-screen'),
      launcherVersion: document.getElementById('launcher-version'),
      launcherStatusText: document.getElementById('launcher-status-text'),
      launcherSpinner: document.getElementById('launcher-spinner'),
      launcherProgressWrap: document.getElementById('launcher-progress-wrap'),
      launcherProgressFill: document.getElementById('launcher-progress-fill'),
      launcherProgressPct: document.getElementById('launcher-progress-pct'),
      launcherProgressDetail: document.getElementById('launcher-progress-detail'),
      menuVersionBadge: document.getElementById('menu-version-badge'),

      // Menu
      botCount: document.getElementById('bot-count-select'),
      botDiff: document.getElementById('bot-diff-select'),
      teamSelect: document.getElementById('team-select'),
      soloMapSelect: document.getElementById('solo-map-select'),
      prematchMapSelect: document.getElementById('prematch-map-select'),
      mpModeSelect: document.getElementById('mp-mode-select'),
      menuNickInput: document.getElementById('menu-nick-input'),
      mpStatusBadge: document.getElementById('mp-status-badge'),
      mpOfflineBanner: document.getElementById('mp-offline-banner'),
      mpErrorBanner: document.getElementById('mp-error-banner'),
      roomsList: document.getElementById('rooms-list'),
      inputRoomCode: document.getElementById('input-room-code'),
      menuNickPreview: document.getElementById('menu-nickname-preview'),
      cs2ModeStrip: document.getElementById('cs2-mode-strip'),
      cs2CardEyebrow: document.getElementById('cs2-card-eyebrow'),
      cs2CardTitle: document.getElementById('cs2-card-title'),
      cs2CardDesc: document.getElementById('cs2-card-desc'),
      cs2GoLabel: document.getElementById('cs2-go-label'),
      cs2OpStripe: document.getElementById('cs2-op-stripe'),
      cs2OpSub: document.getElementById('cs2-op-sub'),

      // Match / Bomb HUD
      matchTopBar: document.getElementById('match-top-bar'),
      blueRoster: document.getElementById('blue-roster'),
      redRoster: document.getElementById('red-roster'),
      iconLong: document.getElementById('icon-long'),
      scoreBlue: document.getElementById('score-blue'),
      scoreRed: document.getElementById('score-red'),
      roundTimerEl: document.getElementById('round-timer'),
      bombStatusTag: document.getElementById('bomb-status-tag'),
      bombActionWrap: document.getElementById('bomb-action-wrap'),
      bombActionLabel: document.getElementById('bomb-action-label'),
      bombProgressFill: document.getElementById('bomb-progress-fill'),
      roundBanner: document.getElementById('round-banner'),
      roundBannerTitle: document.getElementById('round-banner-title'),
      roundBannerSub: document.getElementById('round-banner-sub'),
      iconPistol: document.getElementById('icon-pistol'),
      iconKnife: document.getElementById('icon-knife'),
      ammoRowMin: document.getElementById('ammo-row-min'),

      // Settings
      inputNick: document.getElementById('input-nickname'),
      inputSens: document.getElementById('input-sens'),
      sensValue: document.getElementById('sens-value'),
      inputVolume: document.getElementById('input-volume'),
      volumeValue: document.getElementById('volume-value'),
      inputSfxVolume: document.getElementById('input-sfx-volume'),
      sfxVolumeValue: document.getElementById('sfx-volume-value'),
      inputPixelRatio: document.getElementById('input-pixel-ratio'),
      pixelRatioValue: document.getElementById('pixel-ratio-value'),
      inputFogDist: document.getElementById('input-fog-dist'),
      fogDistValue: document.getElementById('fog-dist-value'),
      stStatusText: document.getElementById('st-status-text'),
      stDisplayHint: document.getElementById('st-display-hint'),
      inputServerUrl: document.getElementById('input-server-url'),
      mpServerUrl: document.getElementById('mp-server-url'),

      // HUD
      modeBadge: document.getElementById('hud-mode-badge'),
      roomPill: document.getElementById('hud-room-pill'),
      roomCode: document.getElementById('hud-room-code'),
      pingPill: document.getElementById('hud-ping-pill'),
      pingVal: document.getElementById('hud-ping'),
      killfeed: document.getElementById('killfeed'),
      crosshair: document.getElementById('crosshair'),
      chTop: document.getElementById('ch-top'),
      chBottom: document.getElementById('ch-bottom'),
      chLeft: document.getElementById('ch-left'),
      chRight: document.getElementById('ch-right'),
      damageIndicator: document.getElementById('damage-indicator'),
      postureBox: document.getElementById('posture-box'),
      postureSvg: document.getElementById('posture-svg'),
      postureLabel: document.getElementById('posture-label'),
      adsBadge: document.getElementById('ads-badge'),
      hitmarker: document.getElementById('hitmarker'),
      hsBadge: document.getElementById('headshot-badge'),
      reloadPrompt: document.getElementById('reload-prompt'),
      hpNum: document.getElementById('hud-hp'),
      hpFill: document.getElementById('hud-hp-fill'),
      kills: document.getElementById('hud-kills'),
      deaths: document.getElementById('hud-deaths'),
      ammo: document.getElementById('hud-ammo'),
      reserve: document.getElementById('hud-reserve'),
      reloadBarWrap: document.getElementById('reload-bar-wrap'),
      reloadBarFill: document.getElementById('reload-bar-fill'),

      // Death / Scoreboard
      killerName: document.getElementById('killer-name'),
      deathKills: document.getElementById('death-kills'),
      deathDeaths: document.getElementById('death-deaths'),
      respawnCountdown: document.getElementById('respawn-countdown'),
      btnRespawn: document.getElementById('btn-respawn'),
      sbMeta: document.getElementById('sb-meta'),
      sbBody: document.getElementById('sb-body'),
    };
  }

  _loadSettings() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      return {
        ...DEFAULT_SETTINGS,
        ...saved,
        graphics: { ...DEFAULT_SETTINGS.graphics, ...(saved.graphics || {}) },
        loadout: { ...DEFAULT_LOADOUT, ...(saved.loadout || {}) },
      };
    } catch {
      return {
        ...DEFAULT_SETTINGS,
        graphics: { ...DEFAULT_SETTINGS.graphics },
        loadout: { ...DEFAULT_LOADOUT },
      };
    }
  }

  _saveSettings() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.settings));
    } catch {
      // ignore storage quota errors
    }
  }

  _applySettingsToUI() {
    this.ui.inputNick.value = this.settings.nickname;
    if (this.ui.menuNickInput) this.ui.menuNickInput.value = this.settings.nickname;
    if (this.ui.teamSelect) this.ui.teamSelect.value = this.settings.preferredTeam || 'blue';
    const savedMap = MAPS_CATALOG[this.settings.mapId] ? this.settings.mapId : 'arena';
    this.selectedMapId = savedMap;
    if (this.ui.soloMapSelect) this.ui.soloMapSelect.value = savedMap;
    if (this.ui.prematchMapSelect) this.ui.prematchMapSelect.value = savedMap;
    this.ui.menuNickPreview.textContent = this.settings.nickname;
    this.ui.inputSens.value = this.settings.sensitivity;
    this.ui.sensValue.textContent = `${Number(this.settings.sensitivity).toFixed(2)}×`;
    this.ui.inputVolume.value = this.settings.volume;
    this.ui.volumeValue.textContent = `${Math.round(this.settings.volume * 100)}%`;
    const sfxV = this.settings.sfxVolume ?? 1.0;
    if (this.ui.inputSfxVolume) this.ui.inputSfxVolume.value = sfxV;
    if (this.ui.sfxVolumeValue) this.ui.sfxVolumeValue.textContent = `${Math.round(sfxV * 100)}%`;
    if (this.ui.inputServerUrl) this.ui.inputServerUrl.value = this.settings.serverUrl || '';
    if (this.ui.mpServerUrl) this.ui.mpServerUrl.value = this.settings.serverUrl || '';
    this.ui.botCount.value = String(this.settings.botCount);
    this.ui.botDiff.value = this.settings.botDifficulty;
    this.sound.setVolume(this.settings.volume);
    this.sound.setSfxVolume(sfxV);
    if (this.player) this.player.setSensitivity(this.settings.sensitivity);
    this._syncSettingsScreenControls();
  }

  _syncSettingsScreenControls() {
    const gfx = this.settings.graphics || DEFAULT_SETTINGS.graphics;
    const setActive = (selector, attr, val) => {
      document.querySelectorAll(selector).forEach((btn) => {
        btn.classList.toggle('active', String(btn.dataset[attr]) === String(val));
      });
    };
    setActive('#st-lang-group .st-seg-btn', 'lang', this.settings.language || 'pt-BR');
    setActive('#st-display-mode-group .st-seg-btn', 'displayMode', this.settings.displayMode || 'windowed');
    setActive('#st-resolution-group .st-seg-btn', 'resolution', this.settings.resolution || '1280x720');
    setActive('#st-preset-group .st-seg-btn', 'preset', this.settings.graphicsPreset || 'high');
    setActive('#st-shadows-group .st-seg-btn', 'shadows', gfx.shadows || 'high');
    setActive('#st-aa-group .st-seg-btn', 'aa', gfx.antialias !== false);
    setActive('#st-particles-group .st-seg-btn', 'particles', gfx.particles !== false);
    setActive('#st-fps-group .st-seg-btn', 'fps', gfx.fpsLimit ?? 0);

    if (this.ui.inputPixelRatio) this.ui.inputPixelRatio.value = String(gfx.pixelRatio ?? 1.25);
    if (this.ui.pixelRatioValue) this.ui.pixelRatioValue.textContent = `${Number(gfx.pixelRatio ?? 1.25).toFixed(2)}×`;
    if (this.ui.inputFogDist) this.ui.inputFogDist.value = String(gfx.fogDistance ?? 1.15);
    if (this.ui.fogDistValue) this.ui.fogDistValue.textContent = `${Math.round(Number(gfx.fogDistance ?? 1.15) * 100)}%`;

    if (this.ui.stDisplayHint) {
      this.ui.stDisplayHint.textContent = window.desktopAPI?.setDisplaySettings
        ? 'Integrado ao app desktop (Electron): aplica janela, bordas e tela cheia.'
        : 'No navegador: Tela Cheia funciona direto; resolução de janela é nativa no app Electron.';
    }
    if (this.ui.stStatusText) {
      const presetLabel = {
        low: 'BAIXO',
        medium: 'MÉDIO',
        high: 'ALTO',
        ultra: 'ULTRA',
        custom: 'PERSONALIZADO',
      }[this.settings.graphicsPreset || 'high'] || 'ALTO';
      const needsRestart = (gfx.antialias !== false) !== this.initialAntialias;
      this.ui.stStatusText.classList.toggle('warn', needsRestart);
      this.ui.stStatusText.textContent = needsRestart
        ? `PREDEFINIÇÃO: ${presetLabel} • REINICIE PARA APLICAR O NOVO ANTIALIASING`
        : `PREDEFINIÇÃO: ${presetLabel} • SALVO EM LOCALSTORAGE`;
    }
  }

  _applyGraphicsSettings() {
    const gfx = this.settings.graphics || DEFAULT_SETTINGS.graphics;
    // Limita pixelRatio em no máximo 1.5 para evitar queda de FPS em monitores 2K/4K ou HiDPI
    const pr = Math.max(0.75, Math.min(1.5, Number(gfx.pixelRatio ?? 1.25)));
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, pr));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.worldEffects?.resize();

    const shadowsOn = gfx.shadows !== 'off';
    this.renderer.shadowMap.enabled = shadowsOn;
    this.renderer.shadowMap.autoUpdate = false;
    if (this.arena?.sunLight) {
      this.arena.sunLight.castShadow = shadowsOn;
      // Limita shadow map a 1024 (Alto/Ultra) ou 512 (Baixo/Médio) para evitar stutter ao girar a câmera
      const targetSize = gfx.shadows === 'high' ? 1024 : 512;
      if (shadowsOn && this.arena.sunLight.shadow.mapSize.x !== targetSize) {
        this.arena.sunLight.shadow.mapSize.set(targetSize, targetSize);
        if (this.arena.sunLight.shadow.map) {
          this.arena.sunLight.shadow.map.dispose();
          this.arena.sunLight.shadow.map = null;
        }
      }
    }
    this.renderer.shadowMap.needsUpdate = true;

    if (this.scene?.fog) {
      const dist = Math.max(0.4, Math.min(2.0, Number(gfx.fogDistance ?? 1.15)));
      this.scene.fog.density = 0.012 / dist;
    }

    this.particlesEnabled = gfx.particles !== false;
    if (this._envMap) {
      this.scene.environment = this.settings.graphicsPreset === 'ultra' ? this._envMap : null;
    }
    if (this.weapon?.scene && this._envMap) {
      this.weapon.scene.environment = this.settings.graphicsPreset === 'ultra' ? this._envMap : null;
    }
  }

  async _applyDisplaySettings(force = false) {
    const displayMode = this.settings.displayMode || 'windowed';
    const resolution = this.settings.resolution || '1280x720';
    // Só aciona o Electron se o modo de tela ou resolução REALMENTE mudou (evita minimizar/perder foco)
    const changed =
      force ||
      this._appliedDisplayMode !== displayMode ||
      (displayMode === 'windowed' && this._appliedResolution !== resolution);
    if (!changed) return;

    this._appliedDisplayMode = displayMode;
    this._appliedResolution = resolution;

    if (window.desktopAPI?.setDisplaySettings) {
      try {
        await window.desktopAPI.setDisplaySettings({ displayMode, resolution, force });
      } catch {
        // ignora erro de IPC
      }
      return;
    }
    // Fallback limpo no navegador
    try {
      if (displayMode === 'fullscreen' || displayMode === 'borderless') {
        if (!document.fullscreenElement) {
          await document.documentElement.requestFullscreen?.();
        }
      } else if (document.fullscreenElement) {
        await document.exitFullscreen?.();
      }
    } catch {
      // ignora bloqueio fora de gesto do usuário
    }
  }

  async _init() {
    // Fluxo de Launcher / Auto-Update quando rodando como app desktop Electron
    await this._runDesktopLauncherFlow();

    this.arena = await buildArena(this.scene, this.assetLoader);
    this.activeMapId = 'arena';
    this._applyGraphicsSettings();
    if (window.desktopAPI?.setDisplaySettings && (this.settings.displayMode !== 'windowed' || this.settings.resolution !== '1280x720')) {
      this._applyDisplaySettings();
    }
    this.botAI = new BotAIController(this.arena, this.raycaster);
    this.grenades = new GrenadeSystem(this.scene, this.arena, this.sound, {
      onFragExplode: (pos, spec, ownerId, team) => this._handleFragExplosion(pos, spec, ownerId, team),
      onFlashExplode: (pos, spec, ownerId, team) => this._handleFlashExplosion(pos, spec, ownerId, team),
    });
    this.weapon = new FirstPersonWeapon(this.assetLoader, this.sound);
    await this.weapon.init();
    this.weapon.scene.environment = this.scene.environment;
    this.weapon.scene.environmentIntensity = this.scene.environmentIntensity;
    this.weapon.applyLoadout(this.settings.loadout || DEFAULT_LOADOUT);
    this.menuOperator = new CharacterEntity('preview', '', '#476783', this.assetLoader, {
      weapon: this.weapon.activeWeapon, skin: this.weapon.loadout.skin,
    });
    await this.menuOperator.init(this.scene);
    this.menuOperator.setState(0, 1.8, 0.35, 2.76);
    this.menuOperator.nameTag.visible = false;
    this._syncMenuOperatorTag();
    this.player = new PlayerController(this.camera, this.arena, this.sound, this.weapon);
    this.player.setSensitivity(this.settings.sensitivity);
    this._initLoadoutUI();
    this._applyCrosshairStyle();

    // Configura cliente multiplayer
    this.network = new NetworkClient({
      onStatus: (status) => this._handleNetworkStatus(status),
      onRoomsList: (rooms) => this._renderRoomsList(rooms),
      onRoomJoined: (data) => this._handleRoomJoined(data),
      onRoomError: (msg) => this._showMpError(msg),
      onPlayerJoined: (p) => this._handleRemotePlayerJoined(p),
      onPlayerLeft: (info) => this._handleRemotePlayerLeft(info),
      onPlayersUpdate: (players) => this._handlePlayersUpdate(players),
      onPlayerShot: (data) => this._handleRemoteShot(data),
      onPlayerHit: (data) => this._handleRemoteHit(data),
      onPlayerKilled: (data) => this._handleRemoteKilled(data),
      onPlayerRespawned: (data) => this._handleRemoteRespawned(data),
      onPing: (ms) => {
        this.ui.pingVal.textContent = String(ms);
      },
    });
    this.network.connect(this.settings.serverUrl);

    this.animate();
  }

  /**
   * Inicializa o Gerenciador Centralizado de Telas (UI State Manager) com pilha de navegação.
   * Garante apenas uma tela ativa por vez e que VOLTAR / ESC sempre retorne à tela anterior.
   */
  _initUIManager() {
    this.uiManager = new UIStateManager({
      onChange: (nextId, prevId) => {
        const isPlayingHud = nextId === 'hud';

        // Ao abrir qualquer menu fora do HUD, libera o Pointer Lock corretamente
        if (!isPlayingHud && document.pointerLockElement === this.canvas) {
          this.isPointerLocked = false;
          document.exitPointerLock?.();
        }

        // Sincroniza o estado do menu rápido de troca de arma (tecla B)
        if (nextId === 'quick-weapon') {
          this.quickWeaponOpen = true;
          this.player?.clearInput();
          this.mouseDownLeft = false;
        } else if (prevId === 'quick-weapon') {
          this.quickWeaponOpen = false;
          this.player?.clearInput();
        }

        // Sincroniza pausa e retomada ao navegar entre menus dentro da partida
        if (this.state === 'playing' || this.state === 'paused') {
          if (nextId === 'hud') {
            this.state = 'playing';
            this._requestPointerLock();
          } else if (nextId === 'pause' && this.state === 'playing') {
            this.state = 'paused';
            this.player?.clearInput();
          }
        }
      },
    });

    // Telas do fluxo principal (fora da partida)
    this.uiManager.register('main-menu', { element: this.ui.mainMenu });
    this.uiManager.register('solo-menu', { element: this.ui.soloMenu });
    this.uiManager.register('mp-menu', { element: this.ui.mpMenu });
    this.uiManager.register('news', { element: this.ui.newsScreen });
    this.uiManager.register('mp-lobby', { element: this.ui.mpModal });
    this.uiManager.register('loadout', { element: this.ui.loadoutModal });
    this.uiManager.register('prematch', { element: this.ui.prematchModal });

    // Configurações pode ser aberta tanto do Menu Principal quanto da Pausa
    this.uiManager.register('settings', {
      element: this.ui.settingsModal,
      onOpen: () => this._applySettingsToUI(),
    });

    // Telas da partida
    this.uiManager.register('hud', { element: this.ui.hud, isGameplay: true });
    this.uiManager.register('pause', { element: this.ui.pauseMenu, keepBackdrop: 'hud' });
    this.uiManager.register('quick-weapon', { element: this.ui.quickWeaponModal, keepBackdrop: 'hud' });
    this.uiManager.register('death', { element: this.ui.deathScreen, keepBackdrop: 'hud' });

    // Tela inicial fixa na raiz da pilha
    this.uiManager.openScreen('main-menu', { resetStack: true });
  }

  /**
   * Exibe a tela de verificação/download de atualização ANTES do menu principal
   * quando empacotado em Electron. No navegador, pula direto ao menu.
   */
  async _runDesktopLauncherFlow() {
    const api = window.desktopAPI;
    if (!api?.isDesktop) {
      if (this.ui.menuVersionBadge) this.ui.menuVersionBadge.textContent = '2.5.0';
      if (this.ui.newsVersionBadge) this.ui.newsVersionBadge.textContent = '2.5.0';
      return;
    }

    try {
      const version = await api.getVersion();
      if (this.ui.menuVersionBadge) this.ui.menuVersionBadge.textContent = version;
      if (this.ui.newsVersionBadge) this.ui.newsVersionBadge.textContent = version;
      this.ui.launcherVersion.textContent = `v${version}`;
    } catch {
      // mantém 2.5.0
    }

    // Esconde o menu enquanto verifica atualizações
    this.ui.mainMenu.classList.add('hidden');
    this.ui.launcherScreen.classList.remove('hidden');

    await new Promise((resolve) => {
      let finished = false;
      const done = (delayMs = 450) => {
        if (finished) return;
        finished = true;
        setTimeout(() => {
          this.ui.launcherScreen.classList.add('hidden');
          this.uiManager.openScreen('main-menu', { resetStack: true });
          resolve();
        }, delayMs);
      };

      const unsubscribe = api.onUpdaterEvent((evt) => {
        switch (evt.type) {
          case 'checking':
            this.ui.launcherStatusText.textContent = evt.message || 'Verificando atualizações...';
            this.ui.launcherProgressWrap.classList.add('hidden');
            break;
          case 'available':
            this.ui.launcherStatusText.textContent = evt.message || 'Atualizando...';
            this.ui.launcherProgressWrap.classList.remove('hidden');
            break;
          case 'progress':
            this.ui.launcherStatusText.textContent = evt.message || `Atualizando... ${evt.percent}%`;
            this.ui.launcherProgressWrap.classList.remove('hidden');
            this.ui.launcherProgressFill.style.width = `${evt.percent}%`;
            this.ui.launcherProgressPct.textContent = `${evt.percent}%`;
            this.ui.launcherProgressDetail.textContent = `${evt.transferredMB} MB / ${evt.totalMB} MB • ${evt.speedKB} KB/s`;
            break;
          case 'downloaded':
            this.ui.launcherStatusText.textContent = evt.message || 'Reiniciando para instalar atualização...';
            this.ui.launcherProgressFill.style.width = '100%';
            this.ui.launcherProgressPct.textContent = '100%';
            // O Electron reinicia automaticamente após ~1.2s
            break;
          case 'not-available':
          case 'error':
            this.ui.launcherStatusText.textContent = evt.message || 'Pronto!';
            this.ui.launcherSpinner.classList.add('hidden');
            unsubscribe();
            done(evt.type === 'error' ? 900 : 350);
            break;
        }
      });

      api.checkForUpdates().catch(() => {
        unsubscribe();
        done(200);
      });
    });
  }

  _bindUIEvents() {
    window.addEventListener('resize', () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      this.menuCamera.aspect = w / h;
      this.menuCamera.updateProjectionMatrix();
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.weapon?.resize(w, h);
      const pr = Number(this.settings.graphics?.pixelRatio ?? 1.25);
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, pr));
      this.renderer.setSize(w, h);
      this.worldEffects.resize();
    });

    // Nickname inline no cartão esquerdo do menu CS2
    this.ui.menuNickInput?.addEventListener('input', () => {
      const nick = this.ui.menuNickInput.value.trim().slice(0, 16) || 'Operador';
      this.settings.nickname = nick;
      this.ui.menuNickPreview.textContent = nick;
      this.ui.inputNick.value = nick;
      this._saveSettings();
    });

    // Helper para salvar seleções rápidas e atualizar etiqueta do operador
    const syncQuickOpts = () => {
      this.settings.botCount = Number(this.ui.botCount.value);
      this.settings.botDifficulty = this.ui.botDiff.value;
      this.settings.preferredTeam = this.ui.teamSelect?.value || 'blue';
      this._saveSettings();
      this._syncMenuOperatorTag();
    };
    const syncMapSelect = (val) => {
      const id = MAPS_CATALOG[val] ? val : 'arena';
      this.selectedMapId = id;
      this.settings.mapId = id;
      if (this.ui.soloMapSelect) this.ui.soloMapSelect.value = id;
      if (this.ui.prematchMapSelect) this.ui.prematchMapSelect.value = id;
      this._saveSettings();
    };
    this.ui.soloMapSelect?.addEventListener('change', (e) => syncMapSelect(e.target.value));
    this.ui.prematchMapSelect?.addEventListener('change', (e) => syncMapSelect(e.target.value));

    this.ui.teamSelect?.addEventListener('change', syncQuickOpts);
    this.ui.botDiff?.addEventListener('change', syncQuickOpts);
    this.ui.botCount?.addEventListener('change', syncQuickOpts);

    // Navegação principal via UI State Manager (pilha real de telas)
    document.querySelectorAll('[data-nav-back]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const fallback = this.state === 'paused' ? 'pause' : 'main-menu';
        this.uiManager.goBack(fallback);
      });
    });

    document.getElementById('btn-nav-solo')?.addEventListener('click', () => {
      this.sound.unlock();
      this.uiManager.openScreen('solo-menu');
    });
    document.getElementById('btn-nav-mp')?.addEventListener('click', () => {
      this.sound.unlock();
      this.uiManager.openScreen('mp-menu');
    });
    document.getElementById('btn-nav-news')?.addEventListener('click', () => {
      this.sound.unlock();
      this.uiManager.openScreen('news');
    });
    document.getElementById('btn-nav-news-top')?.addEventListener('click', () => {
      this.sound.unlock();
      this.uiManager.openScreen('news');
    });

    // Atalho global da tecla ESC para voltar exatamente uma tela na pilha
    window.addEventListener('keydown', (e) => {
      if (e.code !== 'Escape' || e.repeat) return;
      const current = this.uiManager.currentScreen;
      if (!current) return;

      // Na tela pré-partida de MP, cancela a entrada na sala antes de voltar
      if (current === 'prematch' && this.prematchContext?.type === 'mp') {
        this.network?.leaveRoom();
        this.prematchContext = null;
      }

      if (this.state === 'menu' && current !== 'main-menu') {
        e.preventDefault();
        this.uiManager.goBack('main-menu');
      } else if (this.state === 'paused' && current !== 'pause') {
        e.preventDefault();
        this.uiManager.goBack('pause');
      } else if (this.state === 'paused' && current === 'pause') {
        e.preventDefault();
        this.resumeMatch();
      } else if (this.state === 'playing' && current === 'quick-weapon') {
        e.preventDefault();
        this._closeQuickWeaponModal(true);
      }
    });

    // Perfil abre diretamente a aba Geral das Configurações com foco no Nickname
    document.getElementById('btn-menu-profile')?.addEventListener('click', () => {
      this.uiManager.openScreen('settings');
      document.querySelector('.st-tab[data-st-tab="general"]')?.click();
      setTimeout(() => this.ui.inputNick?.focus(), 40);
    });
    document.getElementById('btn-menu-exit')?.addEventListener('click', () => {
      if (window.desktopAPI?.quitApp) {
        window.desktopAPI.quitApp();
      } else {
        this._showToast('Feche a aba para sair do jogo.');
      }
    });

    // Modos solo abrem a Tela Pré-Partida (Time + Arma) empilhada sobre 'solo-menu'
    document.getElementById('btn-mode-ffa')?.addEventListener('click', () => {
      this.sound.unlock();
      syncQuickOpts();
      this._openPrematchScreen({ type: 'solo', gameMode: 'ffa' });
    });
    document.getElementById('btn-mode-team-bots')?.addEventListener('click', () => {
      this.sound.unlock();
      // Modo Time 5x5 (Bots): garante 9 bots (5v5 contando o jogador)
      if (this.ui.botCount) this.ui.botCount.value = '9';
      syncQuickOpts();
      this._openPrematchScreen({ type: 'solo', gameMode: 'team-bots' });
    });
    document.getElementById('btn-mode-bomb')?.addEventListener('click', () => {
      this.sound.unlock();
      syncQuickOpts();
      this._openPrematchScreen({ type: 'solo', gameMode: 'bomb' });
    });

    // Eventos da Tela Pré-Partida — Voltar retorna SEMPRE para a tela anterior
    document.getElementById('btn-close-prematch')?.addEventListener('click', () => {
      if (this.prematchContext?.type === 'mp') {
        this.network?.leaveRoom();
      }
      this.prematchContext = null;
      this.uiManager.goBack('solo-menu');
    });
    this.ui.btnPickBlue?.addEventListener('click', () => {
      this.prematchSelectedTeam = 'blue';
      this.settings.preferredTeam = 'blue';
      if (this.ui.teamSelect) this.ui.teamSelect.value = 'blue';
      this._updatePrematchTeamButtons();
    });
    this.ui.btnPickRed?.addEventListener('click', () => {
      this.prematchSelectedTeam = 'red';
      this.settings.preferredTeam = 'red';
      if (this.ui.teamSelect) this.ui.teamSelect.value = 'red';
      this._updatePrematchTeamButtons();
    });
    document.getElementById('btn-enter-match')?.addEventListener('click', () => {
      const ctx = this.prematchContext;
      if (!ctx) return;
      if (!this.settings.loadout) this.settings.loadout = { ...DEFAULT_LOADOUT };
      this.settings.loadout.primary = this.prematchSelectedWeapon || 'rifle';
      this.settings.preferredTeam = this.prematchSelectedTeam || 'blue';
      this._saveSettings();
      this.weapon?.applyLoadout(this.settings.loadout);
      this.pendingWeapon = null;
      this.ui.prematchModal?.classList.add('hidden');
      this.prematchContext = null;
      if (ctx.type === 'solo') {
        this.startSoloMatch(ctx.gameMode);
      } else {
        this._enterMatchView();
      }
    });

    // Menu rápido de troca de arma em partida (tecla B)
    document.getElementById('btn-close-quick-weapon')?.addEventListener('click', () => {
      this._closeQuickWeaponModal(true);
    });
    // Botões do submenu Multiplayer abrem o lobby pré-selecionado no modo escolhido
    const openMpLobby = (modeKey) => {
      this.sound.unlock();
      syncQuickOpts();
      if (modeKey && this.ui.mpModeSelect) this.ui.mpModeSelect.value = modeKey;
      this.ui.mpErrorBanner.classList.add('hidden');
      this.uiManager.openScreen('mp-lobby');
      if (this.network) {
        this.network.connect(this.settings.serverUrl);
        this.network.requestRooms();
      }
    };
    document.getElementById('btn-mode-tdm')?.addEventListener('click', () => openMpLobby('tdm'));
    document.getElementById('btn-mode-bomb-mp')?.addEventListener('click', () => openMpLobby('bomb'));

    document.getElementById('btn-open-loadout')?.addEventListener('click', () => {
      this.sound.unlock();
      this._refreshLoadoutUI();
      this.uiManager.openScreen('loadout');
    });
    document.getElementById('btn-close-loadout')?.addEventListener('click', () => {
      this.uiManager.goBack(this.state === 'paused' ? 'pause' : 'main-menu');
    });
    document.getElementById('btn-save-loadout')?.addEventListener('click', () => {
      this._saveSettings();
      this.weapon?.applyLoadout(this.settings.loadout);
      this._applyCrosshairStyle();
      this._updateHud();
      this.uiManager.goBack(this.state === 'paused' ? 'pause' : 'main-menu');
      this._showToast('Armamento salvo!');
    });

    // Atalho de salas no topo
    document.getElementById('btn-open-mp').addEventListener('click', () => openMpLobby(null));
    document.getElementById('btn-close-mp').addEventListener('click', () => {
      this.uiManager.goBack('main-menu');
    });
    // Conectar diretamente a um servidor externo (Cloudflare Tunnel / ngrok / Render) pelo lobby MP
    document.getElementById('btn-mp-connect-server')?.addEventListener('click', () => {
      const url = (this.ui.mpServerUrl?.value || '').trim().replace(/\/+$/, '');
      this.settings.serverUrl = url;
      if (this.ui.inputServerUrl) this.ui.inputServerUrl.value = url;
      this._saveSettings();
      this.ui.mpErrorBanner.classList.add('hidden');
      this.network?.connect(url);
      setTimeout(() => this.network?.requestRooms(), 400);
      this._showToast(url ? `Conectando a ${url}...` : 'Reconectando ao servidor local...');
    });
    this.ui.mpServerUrl?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        document.getElementById('btn-mp-connect-server')?.click();
      }
    });

    document.getElementById('btn-refresh-rooms').addEventListener('click', () => {
      this.network?.requestRooms();
    });
    document.getElementById('btn-create-room').addEventListener('click', () => {
      if (!this._ensureOnline()) return;
      const mpMode = this.ui.mpModeSelect?.value || 'ffa';
      const team = this.ui.teamSelect?.value || 'blue';
      this.network.createRoom(this.settings.nickname, mpMode, team);
    });
    document.getElementById('btn-auto-join').addEventListener('click', () => {
      if (!this._ensureOnline()) return;
      const mpMode = this.ui.mpModeSelect?.value || 'ffa';
      const team = this.ui.teamSelect?.value || 'blue';
      this.network.autoJoin(this.settings.nickname, mpMode, team);
    });
    document.getElementById('btn-join-room').addEventListener('click', () => {
      if (!this._ensureOnline()) return;
      const code = this.ui.inputRoomCode.value.trim().toUpperCase();
      if (!code) {
        this._showMpError('Digite o código da sala (ex: A7K2P).');
        return;
      }
      const team = this.ui.teamSelect?.value || 'blue';
      this.network.joinRoom(code, this.settings.nickname, team);
    });
    this.ui.inputRoomCode.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        document.getElementById('btn-join-room').click();
      }
    });

    // Copiar código da sala
    document.getElementById('btn-copy-room').addEventListener('click', () => {
      const code = this.ui.roomCode.textContent;
      navigator.clipboard?.writeText(code).catch(() => {});
      this._showToast(`Código ${code} copiado!`);
    });

    // ==================== TELA CHEIA DE CONFIGURAÇÕES (GERAL / VÍDEO / ÁUDIO) ====================
    const openSettings = (opener) => {
      this.activeSettingsOpener = opener;
      this.uiManager.openScreen('settings');
    };
    document.getElementById('btn-open-settings').addEventListener('click', () => openSettings('menu'));
    document.getElementById('btn-pause-settings').addEventListener('click', () => openSettings('pause'));
    document.getElementById('btn-close-settings').addEventListener('click', () => {
      this.uiManager.goBack(this.state === 'paused' ? 'pause' : 'main-menu');
    });

    // Troca de abas
    document.querySelectorAll('.st-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        const target = tab.dataset.stTab;
        document.querySelectorAll('.st-tab').forEach((t) => t.classList.toggle('active', t === tab));
        document.querySelectorAll('.st-panel').forEach((p) => p.classList.toggle('active', p.dataset.stPanel === target));
      });
    });

    // Idioma
    document.querySelectorAll('#st-lang-group .st-seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.settings.language = btn.dataset.lang;
        this._syncSettingsScreenControls();
      });
    });

    // Modo de Tela (Fullscreen / Sem Bordas / Janela)
    document.querySelectorAll('#st-display-mode-group .st-seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.settings.displayMode = btn.dataset.displayMode;
        this._syncSettingsScreenControls();
        this._applyDisplaySettings();
      });
    });

    // Resolução
    document.querySelectorAll('#st-resolution-group .st-seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.settings.resolution = btn.dataset.resolution;
        this._syncSettingsScreenControls();
        this._applyDisplaySettings();
      });
    });

    // Predefinição gráfica rápida
    document.querySelectorAll('#st-preset-group .st-seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = btn.dataset.preset;
        this.settings.graphicsPreset = preset;
        if (GRAPHICS_PRESETS[preset]) {
          this.settings.graphics = { ...GRAPHICS_PRESETS[preset] };
        }
        this._applyGraphicsSettings();
        this._syncSettingsScreenControls();
      });
    });

    const markCustom = () => {
      this.settings.graphicsPreset = 'custom';
      this._applyGraphicsSettings();
      this._syncSettingsScreenControls();
    };

    // Controles personalizados de vídeo
    document.querySelectorAll('#st-shadows-group .st-seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.settings.graphics.shadows = btn.dataset.shadows;
        markCustom();
      });
    });
    document.querySelectorAll('#st-aa-group .st-seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.settings.graphics.antialias = btn.dataset.aa === 'true';
        markCustom();
      });
    });
    document.querySelectorAll('#st-particles-group .st-seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.settings.graphics.particles = btn.dataset.particles === 'true';
        markCustom();
      });
    });
    document.querySelectorAll('#st-fps-group .st-seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.settings.graphics.fpsLimit = Number(btn.dataset.fps);
        markCustom();
      });
    });
    this.ui.inputPixelRatio?.addEventListener('input', () => {
      const v = Number(this.ui.inputPixelRatio.value);
      this.settings.graphics.pixelRatio = v;
      if (this.ui.pixelRatioValue) this.ui.pixelRatioValue.textContent = `${v.toFixed(2)}×`;
      markCustom();
    });
    this.ui.inputFogDist?.addEventListener('input', () => {
      const v = Number(this.ui.inputFogDist.value);
      this.settings.graphics.fogDistance = v;
      if (this.ui.fogDistValue) this.ui.fogDistValue.textContent = `${Math.round(v * 100)}%`;
      markCustom();
    });

    // Áudio e sensibilidade
    this.ui.inputSens.addEventListener('input', () => {
      const v = Number(this.ui.inputSens.value);
      this.ui.sensValue.textContent = `${v.toFixed(2)}×`;
      this.settings.sensitivity = v;
      this.player?.setSensitivity(v);
    });
    this.ui.inputVolume.addEventListener('input', () => {
      const v = Number(this.ui.inputVolume.value);
      this.ui.volumeValue.textContent = `${Math.round(v * 100)}%`;
      this.settings.volume = v;
      this.sound.setVolume(v);
    });
    this.ui.inputSfxVolume?.addEventListener('input', () => {
      const v = Number(this.ui.inputSfxVolume.value);
      if (this.ui.sfxVolumeValue) this.ui.sfxVolumeValue.textContent = `${Math.round(v * 100)}%`;
      this.settings.sfxVolume = v;
      this.sound.setSfxVolume(v);
    });

    document.getElementById('btn-reset-settings')?.addEventListener('click', () => {
      this.settings.language = DEFAULT_SETTINGS.language;
      this.settings.displayMode = DEFAULT_SETTINGS.displayMode;
      this.settings.resolution = DEFAULT_SETTINGS.resolution;
      this.settings.graphicsPreset = DEFAULT_SETTINGS.graphicsPreset;
      this.settings.graphics = { ...DEFAULT_SETTINGS.graphics };
      this.settings.sensitivity = DEFAULT_SETTINGS.sensitivity;
      this.settings.volume = DEFAULT_SETTINGS.volume;
      this.settings.sfxVolume = DEFAULT_SETTINGS.sfxVolume;
      this._applyGraphicsSettings();
      this._applyDisplaySettings();
      this._applySettingsToUI();
      this._showToast('Configurações restauradas para o padrão.');
    });

    document.getElementById('btn-save-settings').addEventListener('click', (e) => {
      e.preventDefault();
      const cleanNick = this.ui.inputNick.value.trim().slice(0, 16) || 'Operador';
      this.settings.nickname = cleanNick;
      this.settings.sensitivity = Number(this.ui.inputSens.value);
      this.settings.volume = Number(this.ui.inputVolume.value);
      this.settings.sfxVolume = Number(this.ui.inputSfxVolume?.value ?? 1.0);
      this.settings.serverUrl = (this.ui.inputServerUrl?.value || '').trim();
      this._saveSettings();
      this._applySettingsToUI();
      this._applyGraphicsSettings();
      // Só chama o Electron se modo de tela ou resolução realmente mudou (evita minimizar/perder foco)
      this._applyDisplaySettings(false);
      this.network?.connect(this.settings.serverUrl);
      this.uiManager.goBack(this.state === 'paused' ? 'pause' : 'main-menu');
      window.focus?.();
      this._showToast('Configurações aplicadas e salvas!');
    });

    // Pausa & saída
    document.getElementById('btn-resume').addEventListener('click', () => {
      this.resumeMatch();
    });
    document.getElementById('btn-leave-match').addEventListener('click', () => {
      this.returnToMenu();
    });

    // Respawn
    this.ui.btnRespawn.addEventListener('click', () => {
      this.respawnPlayer();
    });
  }

  _bindGameInput() {
    document.addEventListener('pointerlockchange', () => {
      const wasLocked = this.isPointerLocked;
      this.isPointerLocked = document.pointerLockElement === this.canvas;
      // Não pausa se abriu o menu rápido de armas (B) intencionalmente
      if (wasLocked && !this.isPointerLocked && this.state === 'playing' && !this.quickWeaponOpen) {
        this.pauseMatch();
      }
    });

    window.addEventListener('contextmenu', (e) => {
      if (this.state === 'playing' || this.isPointerLocked) {
        e.preventDefault();
      }
    });

    window.addEventListener('mousedown', (e) => {
      if (this.state !== 'playing' || this.quickWeaponOpen) return;
      if (e.button === 3 || e.button === 4) {
        e.preventDefault();
        if (this.isPointerLocked) {
          this.sound.unlock();
          this._handleKnifeAttack(true);
        }
        return;
      }
      if (e.button === 2) {
        e.preventDefault();
        this.player?.setAiming(true);
        return;
      }
      if (e.button !== 0) return;
      if (!this.isPointerLocked) {
        this._requestPointerLock();
        return;
      }
      this.mouseDownLeft = true;
      this.sound.unlock();
      if (this.weapon?.activeWeapon === 'knife') {
        this._handleKnifeAttack(false);
      } else {
        this._handleShoot();
      }
    });

    // Troca nível de zoom da luneta da Sniper com a roda do mouse (4× ↔ 8×)
    window.addEventListener('wheel', () => {
      if (this.state !== 'playing' || !this.player?.isAiming) return;
      if (!this.weapon?.getActiveSpec?.()?.hasScope) return;
      this.player.sniperZoom2 = !this.player.sniperZoom2;
      if (this.ui.scopeZoomTag) {
        this.ui.scopeZoomTag.textContent = this.player.sniperZoom2 ? '8× • SCROLL ZOOM' : '4× • SCROLL ZOOM';
      }
    }, { passive: true });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouseDownLeft = false;
      if (e.button === 2) {
        this.player?.setAiming(false);
      }
    });

    window.addEventListener('keydown', (e) => {
      if (this.state !== 'playing') return;
      if (e.code === 'KeyB') {
        if (e.repeat) return;
        if (this.quickWeaponOpen) this._closeQuickWeaponModal(true);
        else this._openQuickWeaponModal();
        return;
      }
      if (this.quickWeaponOpen) return;
      if (e.code === 'KeyR') {
        this.weapon?.startReload();
      }
      // 1 = Primária | 2 = Secundária (Pistola) | 3 = Faca | G = Granada HE | F = Flash/Smoke
      if (e.code === 'Digit1') {
        this.weapon?.equipSlot('primary');
        this._updateHud();
      }
      if (e.code === 'Digit2') {
        this.weapon?.equipSlot('secondary');
        this._updateHud();
      }
      if (e.code === 'Digit3') {
        this.weapon?.equipSlot('knife');
        this._updateHud();
      }
      if (e.code === 'KeyG') {
        this.sound.unlock();
        this._throwGrenade('frag');
      }
      if (e.code === 'KeyF') {
        this.sound.unlock();
        this._throwGrenade(this.settings.loadout?.tactical || 'flash');
      }
      if (e.code === 'Tab' && (this.state === 'playing' || this.state === 'paused' || this.state === 'dead')) {
        e.preventDefault();
        this.scoreboardOpen = true;
        this._renderScoreboard();
        this.ui.scoreboard.classList.remove('hidden');
      }
      if (e.code === 'Space' && this.state === 'dead' && this.gameMode !== 'bomb') {
        this.respawnPlayer();
      }
    });

    window.addEventListener('keyup', (e) => {
      if (e.code === 'Tab') {
        this.scoreboardOpen = false;
        this.ui.scoreboard.classList.add('hidden');
      }
    });
  }

  // ==================== GERENCIAMENTO DE PARTIDA ====================

  /**
   * Carrega e troca o mapa ativo em tempo real (Arena Clássica, Zona de Guerra ou Edifício).
   * Reaproveita o renderer e descarta corretamente a geometria do mapa anterior.
   */
  async _loadMap(mapId = 'arena') {
    const targetId = MAPS_CATALOG[mapId] ? mapId : 'arena';
    if (this.arena && this.activeMapId === targetId) return this.arena;

    if (this.arena?.group) {
      this.scene.remove(this.arena.group);
      this.arena.group.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
      });
    }

    if (targetId === 'warzone') {
      this.arena = buildWarzoneMap(this.scene);
    } else if (targetId === 'building') {
      this.arena = buildBuildingMap(this.scene);
    } else {
      this.arena = await buildArena(this.scene, this.assetLoader);
    }

    this.activeMapId = targetId;
    if (this.botAI) this.botAI.arena = this.arena;
    if (this.player) this.player.arena = this.arena;
    if (this.grenades) this.grenades.arena = this.arena;
    this._applyGraphicsSettings();
    this.renderer.shadowMap.needsUpdate = true;
    return this.arena;
  }

  async startSoloMatch(gameMode = 'ffa') {
    await this._loadMap(this.selectedMapId || this.settings.mapId || 'arena');
    this._clearEntities();
    this.mode = 'solo';
    this.gameMode = gameMode;
    this.kills = 0;
    this.deaths = 0;
    this.teamScores = { blue: 0, red: 0 };
    this.hp = GAME_CONFIG.player.maxHp;

    const isTeamMode = gameMode === 'team-bots' || gameMode === 'bomb';
    this.playerTeam = isTeamMode ? (this.settings.preferredTeam || 'blue') : 'none';
    this.weapon.setTeamColor(this.playerTeam);

    const labels = {
      ffa: 'FFA • BOTS',
      'team-bots': '3V3 • BOTS ALIADOS',
      bomb: 'BOMBA • S&D',
    };
    this.ui.modeBadge.textContent = labels[gameMode] || 'SOLO';
    this.ui.roomPill.classList.add('hidden');
    this.ui.pingPill.classList.add('hidden');
    this.ui.killfeed.innerHTML = '';
    this.ui.roundBanner.classList.add('hidden');
    this.ui.bombActionWrap.classList.add('hidden');
    this.ui.scoreBlue.classList.toggle('hidden', !isTeamMode);
    this.ui.scoreRed.classList.toggle('hidden', !isTeamMode);
    this.arena.setBombSitesVisible(gameMode === 'bomb');
    this.arena.setBombProp(false);

    this.matchTimer = 300;
    this.roundTimer = 90;
    this.roundEnded = false;
    this.roundEndDelay = 0;
    this.bombPlanted = false;
    this.bombPos = null;
    this.bombTimer = 35;
    this.bombBeepCooldown = 1.0;
    this.bombActionProgress = 0;
    this._updateTeamBar();

    const mapTeamBases = this.arena?.teamBases || TEAM_BASES;
    const mapSpawns = this.arena?.spawnPoints || SPAWN_POINTS;

    // Em modos de time / bomba, nasce sempre na base fixa do próprio time
    const playerSpawn = isTeamMode ? mapTeamBases[this.playerTeam][0] : mapSpawns[5 % mapSpawns.length];
    this.player.spawn(playerSpawn);
    this.weapon.resetAmmo();
    this._updateHud();

    const diffCfg = GAME_CONFIG.bots.difficulties[this.settings.botDifficulty] || GAME_CONFIG.bots.difficulties.medium;
    const ffaColors = ['#a84638', '#3e6685', '#c28836', '#55704a', '#7d543e', '#9e4b52'];

    const roster = [];
    if (isTeamMode) {
      const want5v5 = Number(this.settings.botCount || 0) >= 9;
      const allyCount = want5v5 ? 4 : 2;
      const enemyCount = want5v5 ? 5 : 3;
      const enemyTeam = this.playerTeam === 'blue' ? 'red' : 'blue';
      const allyBases = mapTeamBases[this.playerTeam];
      const enemyBases = mapTeamBases[enemyTeam];
      for (let i = 0; i < allyCount; i++) {
        roster.push({
          team: this.playerTeam,
          isAlly: true,
          color: TEAM_COLORS[this.playerTeam],
          name: `Aliado ${i + 1}`,
          sp: allyBases[(i + 1) % allyBases.length],
        });
      }
      for (let i = 0; i < enemyCount; i++) {
        roster.push({
          team: enemyTeam,
          isAlly: false,
          color: TEAM_COLORS[enemyTeam],
          name: GAME_CONFIG.bots.names[i % GAME_CONFIG.bots.names.length],
          sp: enemyBases[i % enemyBases.length],
        });
      }
    } else {
      const botCount = this.settings.botCount || GAME_CONFIG.bots.defaultCount;
      for (let i = 0; i < botCount; i++) {
        roster.push({
          team: 'none',
          isAlly: false,
          color: ffaColors[i % ffaColors.length],
          name: GAME_CONFIG.bots.names[i % GAME_CONFIG.bots.names.length],
          sp: mapSpawns[i % mapSpawns.length],
        });
      }
    }

    const botWeapons = ['rifle', 'ak', 'smg', 'shotgun', 'sniper', 'pistol'];
    const botSkins = Object.keys(WEAPON_SKINS);
    for (let i = 0; i < roster.length; i++) {
      const r = roster[i];
      const id = `bot_${i}`;
      const botWeapon = botWeapons[i % botWeapons.length];
      const botSkin = botSkins[i % botSkins.length];
      const entity = new CharacterEntity(id, r.name, r.color, this.assetLoader, {
        isAlly: r.isAlly,
        team: r.team,
        weapon: botWeapon,
        skin: botSkin,
      });
      await entity.init(this.scene);
      entity.setState(r.sp.x, r.sp.y, r.sp.z, r.sp.yaw, false);

      const bot = {
        id,
        name: r.name,
        team: r.team,
        weaponId: botWeapon,
        skinId: botSkin,
        blindTimer: 0,
        assignedSite: i % 2 === 0 ? 'A' : 'B',
        spawnPoint: r.sp,
        entity,
        pos: new THREE.Vector3(r.sp.x, r.sp.y, r.sp.z),
        yaw: r.sp.yaw,
        hp: 100,
        alive: true,
        kills: 0,
        deaths: 0,
        fireCooldown: 0.7 + Math.random() * 0.8,
        respawnTimer: 0,
        diff: diffCfg,
      };
      this.botAI.initBotState(bot);
      this.bots.set(id, bot);
    }

    this.fragCount = 1;
    this.tacticalCount = 1;
    this.flashOverlayAlpha = 0;
    this.grenades?.clear();
    this.weapon?.applyLoadout(this.settings.loadout || DEFAULT_LOADOUT);
    this.weapon?.resetAmmo();

    if (gameMode === 'bomb') {
      this.sound.playRoundStinger(true);
    }
    this._enterMatchView();
  }

  _updateRoster(element, alive, total) {
    if (element.childElementCount === total && element.dataset.alive === String(alive)) return;
    element.dataset.alive = String(alive);
    element.setAttribute('aria-label', alive + ' de ' + total + ' vivos');
    while (element.childElementCount > total) element.lastElementChild.remove();
    while (element.childElementCount < total) element.appendChild(document.createElement('i'));
    for (let i = 0; i < total; i++) element.children[i].classList.toggle('down', i >= alive);
  }

  _updateTeamBar() {
    if (!this.ui.scoreBlue) return;
    const teams = this.gameMode !== 'ffa';
    const online = this.mode === 'multiplayer';
    let blue = 0, red = 0, blueAlive = 0, redAlive = 0;
    let blueScore = this.teamScores.blue, redScore = this.teamScores.red;
    if (teams) {
      const localBlue = this.playerTeam === 'blue';
      blue = Number(localBlue);
      red = Number(this.playerTeam === 'red');
      blueAlive = this.player?.alive ? blue : 0;
      redAlive = this.player?.alive ? red : 0;
      if (online) {
        blueScore = blue * this.kills;
        redScore = red * this.kills;
      }
      const members = online ? this.remotePlayers : this.bots;
      for (const member of members.values()) {
        if (member.team === 'blue') {
          blue++;
          if (member.alive) blueAlive++;
          if (online) blueScore += member.kills || 0;
        } else if (member.team === 'red') {
          red++;
          if (member.alive) redAlive++;
          if (online) redScore += member.kills || 0;
        }
      }
    }
    this._updateRoster(this.ui.blueRoster, blueAlive, blue);
    this._updateRoster(this.ui.redRoster, redAlive, red);
    if (this.ui.scoreBlue.textContent !== String(blueScore)) this.ui.scoreBlue.textContent = String(blueScore);
    if (this.ui.scoreRed.textContent !== String(redScore)) this.ui.scoreRed.textContent = String(redScore);
    const activeTimer =
      this.gameMode === 'bomb'
        ? this.bombPlanted
          ? this.bombTimer
          : this.roundTimer
        : this.matchTimer;
    const secs = Math.max(0, Math.ceil(activeTimer));
    const mm = String(Math.floor(secs / 60)).padStart(2, '0');
    const ss = String(secs % 60).padStart(2, '0');
    const time = `${mm}:${ss}`;
    if (this.ui.roundTimerEl.textContent !== time) this.ui.roundTimerEl.textContent = time;
    this.ui.bombStatusTag.classList.toggle('hidden', !this.bombPlanted);
  }

  _resetBombRound() {
    this.roundTimer = 90;
    this.roundEnded = false;
    this.bombPlanted = false;
    this.bombPos = null;
    this.bombTimer = 35;
    this.bombBeepCooldown = 1.0;
    this.bombActionProgress = 0;
    this.arena.setBombProp(false);
    this.ui.roundBanner.classList.add('hidden');
    this.ui.bombActionWrap.classList.add('hidden');

    const mapTeamBases = this.arena?.teamBases || TEAM_BASES;
    const mapSpawns = this.arena?.spawnPoints || SPAWN_POINTS;
    const playerSpawn = mapTeamBases[this.playerTeam]?.[0] || mapSpawns[5 % mapSpawns.length];
    this.hp = GAME_CONFIG.player.maxHp;
    this.fragCount = 1;
    this.tacticalCount = 1;
    this.flashOverlayAlpha = 0;
    this.killcam.active = false;
    this.ui.killcamBar?.classList.add('hidden');
    this._applyPendingWeaponIfAny();
    this.grenades?.clear();
    this.player.spawn(playerSpawn);
    this.weapon.resetAmmo();
    this.ui.deathScreen.classList.add('hidden');
    this.state = 'playing';

    for (const bot of this.bots.values()) {
      const sp = bot.spawnPoint || SPAWN_POINTS[0];
      bot.pos.set(sp.x, sp.y, sp.z);
      bot.yaw = sp.yaw;
      bot.hp = 100;
      bot.alive = true;
      bot.entity.setState(sp.x, sp.y, sp.z, sp.yaw, true);
      bot.entity.setAlive(true);
      this.botAI.initBotState(bot);
    }
    this._updateHud();
    this._updateTeamBar();
    this.sound.playRoundStinger(true);
  }

  _finishBombRound(winnerTeam, reason) {
    if (this.roundEnded) return;
    this.roundEnded = true;
    this.roundEndDelay = 3.2;
    this.teamScores[winnerTeam] += 1;
    this._updateTeamBar();

    const won = winnerTeam === this.playerTeam;
    this.sound.playRoundStinger(won);
    this.ui.roundBannerTitle.textContent = won ? 'RODADA VENCIDA!' : 'RODADA PERDIDA';
    this.ui.roundBannerSub.textContent = reason;
    this.ui.roundBanner.classList.remove('hidden');

    if (this.teamScores.blue >= 5 || this.teamScores.red >= 5) {
      this.ui.roundBannerTitle.textContent = won ? 'VITÓRIA NA PARTIDA!' : 'DERROTA NA PARTIDA';
      this.ui.roundBannerSub.textContent = `Placar final: Azul ${this.teamScores.blue} × ${this.teamScores.red} Terracota — voltando ao menu...`;
      this.roundEndDelay = 4.6;
      this.matchFinished = true;
    }
  }

  _enterMatchView() {
    this.state = 'playing';
    this.player.clearInput();
    this.uiManager.openScreen('hud', { resetStack: true });
    this._requestPointerLock();
  }

  _requestPointerLock() {
    // A entrada assíncrona da partida pode expirar o gesto inicial.
    // O próximo clique no canvas pode capturar o mouse novamente.
    this.canvas.requestPointerLock?.()?.catch(() => {});
  }

  pauseMatch() {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.player.clearInput();
    this.uiManager.openScreen('pause');
  }

  resumeMatch() {
    if (this.state !== 'paused') return;
    this.state = 'playing';
    this.uiManager.openScreen('hud', { resetStack: true });
    this._requestPointerLock();
  }

  returnToMenu() {
    if (this.respawnTimer) {
      clearInterval(this.respawnTimer);
      this.respawnTimer = null;
    }
    if (this.mode === 'multiplayer') {
      this.network?.leaveRoom();
    }
    this._clearEntities();
    this.mode = null;
    this.state = 'menu';
    this.player?.clearInput();
    document.exitPointerLock?.();

    this.ui.killcamBar?.classList.add('hidden');
    this.killcam.active = false;
    this.quickWeaponOpen = false;
    this.pendingWeapon = null;
    this.ui.scoreboard.classList.add('hidden');
    this.ui.scoreBlue?.classList.add('hidden');
    this.ui.scoreRed?.classList.add('hidden');
    this.ui.roundBanner.classList.add('hidden');
    this.ui.bombActionWrap.classList.add('hidden');
    this.arena?.setBombSitesVisible(false);
    this.arena?.setBombProp(false);
    this.matchFinished = false;
    // Garante o operador do menu sobre o pátio claro da Arena Clássica
    if (this.activeMapId && this.activeMapId !== 'arena') {
      this._loadMap('arena');
    }
    this.uiManager.openScreen('main-menu', { resetStack: true });
  }

  _initLoadoutUI() {
    if (!this.settings.loadout) this.settings.loadout = { ...DEFAULT_LOADOUT };
    const lo = this.settings.loadout;

    // Presets de classe
    if (this.ui.classPresetsGrid) {
      this.ui.classPresetsGrid.innerHTML = '';
      for (const preset of Object.values(CLASS_PRESETS)) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'class-btn';
        btn.dataset.classId = preset.id;
        btn.innerHTML = `<strong>${preset.label}</strong><span>${preset.desc}</span>`;
        btn.addEventListener('click', () => {
          lo.primary = preset.primary;
          lo.secondary = preset.secondary;
          lo.tactical = preset.tactical;
          this._refreshLoadoutUI();
        });
        this.ui.classPresetsGrid.appendChild(btn);
      }
    }

    // Swatches de skin da arma
    if (this.ui.skinSwatches) {
      this.ui.skinSwatches.innerHTML = '';
      for (const skin of Object.values(WEAPON_SKINS)) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'swatch-btn';
        btn.dataset.skinId = skin.id;
        btn.innerHTML = `<span class="dot" style="background:${skin.swatch}"></span>${skin.label}`;
        btn.addEventListener('click', () => {
          lo.skin = skin.id;
          this._refreshLoadoutUI();
        });
        this.ui.skinSwatches.appendChild(btn);
      }
    }

    // Swatches de cor da mira
    if (this.ui.chColorSwatches) {
      this.ui.chColorSwatches.innerHTML = '';
      for (const c of CROSSHAIR_COLORS) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'swatch-btn';
        btn.dataset.chColor = c.id;
        btn.innerHTML = `<span class="dot" style="background:${c.id}"></span>${c.label}`;
        btn.addEventListener('click', () => {
          lo.crosshairColor = c.id;
          this._refreshLoadoutUI();
          this._applyCrosshairStyle();
        });
        this.ui.chColorSwatches.appendChild(btn);
      }
    }

    this.ui.selectPrimary?.addEventListener('change', () => {
      lo.primary = this.ui.selectPrimary.value;
      this._refreshLoadoutUI();
    });
    this.ui.selectTactical?.addEventListener('change', () => {
      lo.tactical = this.ui.selectTactical.value;
      this._refreshLoadoutUI();
    });
    this.ui.inputChSize?.addEventListener('input', () => {
      lo.crosshairSize = Number(this.ui.inputChSize.value);
      this._refreshLoadoutUI();
      this._applyCrosshairStyle();
    });

    this._refreshLoadoutUI();
  }

  _refreshLoadoutUI() {
    const lo = this.settings.loadout || DEFAULT_LOADOUT;
    if (this.ui.selectPrimary) this.ui.selectPrimary.value = lo.primary;
    if (this.ui.selectTactical) this.ui.selectTactical.value = lo.tactical;
    if (this.ui.inputChSize) this.ui.inputChSize.value = String(lo.crosshairSize || 1.0);
    if (this.ui.chSizeValue) this.ui.chSizeValue.textContent = `${Number(lo.crosshairSize || 1.0).toFixed(1)}×`;
    this.menuOperator?.setEquippedWeapon(lo.primary, lo.skin);
    if (this.ui.menuLoadoutBadge) this.ui.menuLoadoutBadge.textContent = WEAPONS[lo.primary]?.shortName || 'M4-T';
    this._syncMenuOperatorTag();

    this.ui.classPresetsGrid?.querySelectorAll('.class-btn').forEach((b) => {
      const p = CLASS_PRESETS[b.dataset.classId];
      b.classList.toggle('active', Boolean(p && p.primary === lo.primary && p.tactical === lo.tactical));
    });
    this.ui.skinSwatches?.querySelectorAll('.swatch-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.skinId === lo.skin);
    });
    this.ui.chColorSwatches?.querySelectorAll('.swatch-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.chColor === lo.crosshairColor);
    });
    if (this.ui.chPreview) {
      const scale = Number(lo.crosshairSize || 1.0);
      this.ui.chPreview.style.transform = `scale(${scale})`;
      this.ui.chPreview.querySelectorAll('span').forEach((s) => {
        s.style.background = lo.crosshairColor || '#f6f2e8';
      });
    }
  }

  _syncMenuOperatorTag() {
    const lo = this.settings.loadout || DEFAULT_LOADOUT;
    const team = this.settings.preferredTeam || 'blue';
    const weaponName = WEAPONS[lo.primary]?.shortName || 'M4-T';
    if (this.ui.menuNickPreview) {
      this.ui.menuNickPreview.textContent = this.settings.nickname || 'Operador';
    }
    if (this.ui.cs2OpStripe) {
      this.ui.cs2OpStripe.classList.toggle('red', team === 'red');
      this.ui.cs2OpStripe.classList.toggle('blue', team !== 'red');
    }
    if (this.ui.cs2OpSub) {
      const teamLabel = team === 'red' ? 'TIME VERMELHO' : 'TIME AZUL';
      this.ui.cs2OpSub.textContent = `${teamLabel} • ${weaponName}`;
    }
  }

  _applyCrosshairStyle() {
    const lo = this.settings.loadout || DEFAULT_LOADOUT;
    const color = lo.crosshairColor || '#f6f2e8';
    const scale = Number(lo.crosshairSize || 1.0);
    if (this.ui.crosshair) {
      this.ui.crosshair.style.transform = `scale(${scale})`;
      this.ui.crosshair.querySelectorAll('span').forEach((s) => {
        s.style.background = color;
      });
    }
  }

  _throwGrenade(type) {
    if (this.state !== 'playing' || !this.player.alive || !this.grenades) return;
    if (type === 'frag') {
      if (this.fragCount <= 0) {
        this._showToast('Sem granadas HE');
        return;
      }
      this.fragCount -= 1;
    } else {
      if (this.tacticalCount <= 0) {
        this._showToast(`Sem ${GRENADES[type]?.shortName || 'granada'}`);
        return;
      }
      this.tacticalCount -= 1;
    }

    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
    const origin = this.camera.position.clone().addScaledVector(fwd, 0.75).add(new THREE.Vector3(0, -0.1, 0));
    this.grenades.throwGrenade(type, origin, fwd, 'local', this.playerTeam);
    this.weapon?.triggerGrenadeThrowAnim?.();
    this._updateHud();
  }

  _handleFragExplosion(pos, spec, _ownerId, ownerTeam) {
    const distSelf = this.player.getEyePosition().distanceTo(pos);
    if (distSelf < spec.radius && this.player.alive && this.state === 'playing') {
      const dmg = Math.round(spec.maxDamage * (1 - distSelf / spec.radius) * 0.65);
      if (dmg > 0) this._applyDamageToLocalPlayer(dmg, 'Granada HE', false, pos);
    }
    for (const bot of this.bots.values()) {
      if (!bot.alive) continue;
      if (ownerTeam !== 'none' && bot.team === ownerTeam) continue;
      const d = bot.pos.distanceTo(pos);
      if (d < spec.radius) {
        const dmg = Math.round(spec.maxDamage * (1 - d / spec.radius));
        this._applyRawDamageToBot(bot, dmg, 'HE');
      }
    }
    this._spawnDustPuff(pos, 0x5c5248, 12, 0.45);
    this._spawnImpactSparks(pos, 0xffaa33, 14);
  }

  _handleFlashExplosion(pos, spec) {
    // Cegueira direcional suave para o jogador
    const playerEye = this.player.getEyePosition();
    const dSelf = playerEye.distanceTo(pos);
    if (dSelf < spec.radius && this.player.alive && this.state === 'playing') {
      const toFlash = new THREE.Vector3().subVectors(pos, playerEye).normalize();
      const camFwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
      const facing = Math.max(0.2, camFwd.dot(toFlash));
      const strength = Math.min(1, (1 - dSelf / spec.radius) * 1.45 * facing);
      this.flashOverlayAlpha = Math.max(this.flashOverlayAlpha, strength * 1.0);
    }
    // Atordoa bots próximos!
    for (const bot of this.bots.values()) {
      if (!bot.alive) continue;
      if (bot.pos.distanceTo(pos) < spec.radius) {
        bot.blindTimer = Math.max(bot.blindTimer || 0, spec.blindDurationSec);
        bot.fireCooldown = Math.max(bot.fireCooldown, spec.blindDurationSec);
      }
    }
  }

  _applyRawDamageToBot(bot, dmg, label = '') {
    if (!bot || !bot.alive || dmg <= 0) return;
    bot.hp = Math.max(0, bot.hp - dmg);
    bot.entity.setHp(bot.hp);
    bot.entity.triggerHitFlash(false);
    this._showHitmarker(false);
    if (bot.hp <= 0) {
      bot.alive = false;
      bot.deaths += 1;
      bot.entity.setAlive(false);
      bot.respawnTimer = this.gameMode === 'bomb' ? 9999 : GAME_CONFIG.bots.respawnDelayMs / 1000;
      this.kills += 1;
      if (this.gameMode === 'team-bots' && this.playerTeam !== 'none') {
        this.teamScores[this.playerTeam] += 1;
        this._updateTeamBar();
      }
      this.sound.playKill();
      this._addKillFeed(this.settings.nickname, label ? `${bot.name} (${label})` : bot.name, false);
      this._updateHud();
    }
  }

  _renderWeaponCardGrid(container, selectedId, onPick) {
    if (!container) return;
    const primaryIds = ['rifle', 'ak', 'smg', 'shotgun', 'sniper'];
    const skin = this.settings.loadout?.skin || 'matte_black';
    const thumbs = getWeaponThumbnails(primaryIds, skin);

    container.innerHTML = '';
    for (const id of primaryIds) {
      const w = WEAPONS[id];
      if (!w) continue;
      const st = w.stats || { damage: 50, fireRate: 50, accuracy: 50 };
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `weapon-pick-card${selectedId === id ? ' active' : ''}`;
      card.dataset.weaponId = id;
      card.innerHTML = `
        <img src="${thumbs[id] || ''}" alt="${w.name}" />
        <div class="weapon-pick-head">
          <strong>${w.name}</strong>
          <span>${w.magSize}/${w.reserveAmmo}</span>
        </div>
        <div class="stat-bars">
          <div class="stat-row"><span>Dano</span><div class="stat-track"><div class="stat-fill" style="width:${st.damage}%"></div></div></div>
          <div class="stat-row"><span>Cadência</span><div class="stat-track"><div class="stat-fill" style="width:${st.fireRate}%"></div></div></div>
          <div class="stat-row"><span>Precisão</span><div class="stat-track"><div class="stat-fill" style="width:${st.accuracy}%"></div></div></div>
        </div>
      `;
      card.addEventListener('click', () => onPick(id));
      container.appendChild(card);
    }
  }

  _updatePrematchTeamButtons() {
    this.ui.btnPickBlue?.classList.toggle('active', this.prematchSelectedTeam === 'blue');
    this.ui.btnPickRed?.classList.toggle('active', this.prematchSelectedTeam === 'red');
  }

  _openPrematchScreen(ctx) {
    this.prematchContext = ctx;
    this.prematchSelectedWeapon = this.settings.loadout?.primary || 'rifle';
    this.prematchSelectedTeam = ctx.type === 'mp' && ctx.team !== 'none'
      ? ctx.team
      : (this.settings.preferredTeam || 'blue');

    const modeName = ctx.type === 'solo' ? ctx.gameMode : (ctx.mode || 'ffa');
    const isTeam = modeName !== 'ffa';
    this.ui.prematchTeamSection?.classList.toggle('hidden', !isTeam);

    if (this.ui.prematchTitle) {
      this.ui.prematchTitle.textContent =
        modeName === 'bomb'
          ? 'Modo Bomba — Preparação'
          : modeName === 'team-bots'
          ? 'Time com Bots 3v3 — Preparação'
          : modeName === 'tdm'
          ? 'PvP 2 Times — Preparação'
          : 'Todos contra Todos — Armamento';
    }

    // Conta operadores já em cada time
    let blues = 0;
    let reds = 0;
    if (ctx.type === 'solo' && isTeam) {
      blues = 2;
      reds = 3;
      if (this.prematchSelectedTeam === 'red') {
        blues = 3;
        reds = 2;
      }
    } else if (ctx.type === 'mp') {
      for (const p of ctx.players || []) {
        if (p.team === 'blue') blues += 1;
        else if (p.team === 'red') reds += 1;
      }
    }
    if (this.ui.prematchBlueCount) this.ui.prematchBlueCount.textContent = `${blues} operador${blues === 1 ? '' : 'es'}`;
    if (this.ui.prematchRedCount) this.ui.prematchRedCount.textContent = `${reds} operador${reds === 1 ? '' : 'es'}`;

    this._updatePrematchTeamButtons();
    this._renderWeaponCardGrid(this.ui.prematchWeaponGrid, this.prematchSelectedWeapon, (wId) => {
      this.prematchSelectedWeapon = wId;
      this.ui.prematchWeaponGrid?.querySelectorAll('.weapon-pick-card').forEach((el) => {
        el.classList.toggle('active', el.dataset.weaponId === wId);
      });
    });

    this.uiManager.openScreen('prematch');
  }

  _openQuickWeaponModal() {
    if (this.state !== 'playing' || !this.player?.alive) return;
    const currentPick = this.pendingWeapon || this.settings.loadout?.primary || 'rifle';
    this._renderWeaponCardGrid(this.ui.quickWeaponGrid, currentPick, (wId) => {
      // Regra: NÃO troca no meio da vida — salva como armaPendente (pendingWeapon)!
      this.pendingWeapon = wId;
      const wName = WEAPONS[wId]?.shortName || wId;
      this._showToast(`Nova arma equipada no próximo respawn: ${wName}`);
      this._updateHud();
      this._closeQuickWeaponModal(true);
    });
    this.uiManager.openScreen('quick-weapon');
  }

  _closeQuickWeaponModal(relock = false) {
    this.quickWeaponOpen = false;
    this.player?.clearInput();
    this.uiManager.openScreen('hud', { resetStack: true });
    if (relock && this.state === 'playing') {
      this._requestPointerLock();
    }
  }

  _applyPendingWeaponIfAny() {
    if (!this.pendingWeapon) return;
    const wId = this.pendingWeapon;
    this.pendingWeapon = null;
    if (!this.settings.loadout) this.settings.loadout = { ...DEFAULT_LOADOUT };
    this.settings.loadout.primary = wId;
    this._saveSettings();
    this.weapon?.applyLoadout(this.settings.loadout);
    this._showToast(`Equipado: ${WEAPONS[wId]?.name || wId}`);
  }

  _recordEntityHistory(dt) {
    this.historyRecordTimer += dt;
    if (this.historyRecordTimer < 0.08) return;
    this.historyRecordTimer = 0;
    const now = performance.now() * 0.001;
    const maxAge = 3.2;

    const push = (id, pos, yaw) => {
      if (!this.entityHistory.has(id)) this.entityHistory.set(id, []);
      const arr = this.entityHistory.get(id);
      arr.push({ t: now, x: pos.x, y: pos.y, z: pos.z, yaw });
      while (arr.length > 0 && now - arr[0].t > maxAge) arr.shift();
    };

    if (this.mode === 'solo') {
      for (const b of this.bots.values()) {
        if (b.alive) push(b.id, b.pos, b.yaw);
      }
    } else if (this.mode === 'multiplayer') {
      for (const rp of this.remotePlayers.values()) {
        if (rp.alive) push(rp.id, rp.entity.root.position, rp.entity.root.rotation.y);
      }
    }
  }

  _clearEntities() {
    for (const bot of this.bots.values()) {
      bot.entity.dispose(this.scene);
    }
    this.bots.clear();

    for (const rp of this.remotePlayers.values()) {
      rp.entity.dispose(this.scene);
    }
    this.remotePlayers.clear();

    for (const t of this.tracers) {
      this.scene.remove(t.mesh);
      this.freeTracers.push(t);
    }
    for (const p of this.particles) {
      this.scene.remove(p.mesh);
      (p.grow ? this.freeDust : this.freeParticles).push(p);
    }
    this.tracers.length = this.particles.length = 0;
    this.grenades?.clear();
    this.flashOverlayAlpha = 0;
    if (this.ui.flashOverlay) this.ui.flashOverlay.style.opacity = '0';
  }

  // Ataque corpo a corpo com faca tática (55 frontal / 100 costas = eliminação instantânea!)
  _handleKnifeAttack(isQuick = false) {
    if (!this.weapon?.triggerKnifeSlash(isQuick)) return;

    this.raycaster.setFromCamera(new THREE.Vector2(0, 0), this.camera);
    this.raycaster.far = GAME_CONFIG.knife.range;

    const entityMeshes = [];
    if (this.mode === 'solo') {
      for (const bot of this.bots.values()) {
        if (bot.alive) entityMeshes.push(...bot.entity.hitboxMeshes);
      }
    } else if (this.mode === 'multiplayer') {
      for (const rp of this.remotePlayers.values()) {
        if (rp.alive) entityMeshes.push(...rp.entity.hitboxMeshes);
      }
    }

    const hits = this.raycaster.intersectObjects(entityMeshes, false);
    const wallHits = this.raycaster.intersectObjects(this.arena.shootTargets, false);
    const wallDist = wallHits.length > 0 ? wallHits[0].distance : GAME_CONFIG.knife.range;

    if (hits.length > 0 && hits[0].distance <= wallDist) {
      const targetId = hits[0].object.userData.entityId;
      const hitPoint = hits[0].point.clone();

      // Detecta facada pelas costas comparando direção do atacante e do alvo
      const playerFwd = new THREE.Vector3(-Math.sin(this.player.yaw), 0, -Math.cos(this.player.yaw));
      let isBackstab = false;
      let targetObj = this.mode === 'solo' ? this.bots.get(targetId) : this.remotePlayers.get(targetId);
      if (targetObj && targetObj.entity) {
        const tYaw = targetObj.entity.root.rotation.y;
        const targetFwd = new THREE.Vector3(-Math.sin(tYaw), 0, -Math.cos(tYaw));
        isBackstab = playerFwd.dot(targetFwd) > 0.35;
      }

      if (this.mode === 'solo' && targetObj) {
        if (this.playerTeam !== 'none' && targetObj.team === this.playerTeam) {
          this.sound.playKnifeSwing(false);
          return;
        }
        const dmg = isBackstab ? GAME_CONFIG.knife.backstabDamage : GAME_CONFIG.knife.damage;
        this.sound.playKnifeSwing(true);
        this._spawnImpactSparks(hitPoint, isBackstab ? 0xd94848 : 0xd99b38, 7);
        targetObj.hp = Math.max(0, targetObj.hp - dmg);
        targetObj.entity.setHp(targetObj.hp);
        targetObj.entity.triggerHitFlash();
        this._showHitmarker(isBackstab);
        if (targetObj.hp <= 0) {
          targetObj.alive = false;
          targetObj.deaths += 1;
          targetObj.entity.setAlive(false);
          targetObj.respawnTimer = this.gameMode === 'bomb' ? 9999 : GAME_CONFIG.bots.respawnDelayMs / 1000;
          this.kills += 1;
          if (this.gameMode === 'team-bots' && this.playerTeam !== 'none') {
            this.teamScores[this.playerTeam] += 1;
            this._updateTeamBar();
          }
          this.sound.playKill();
          this._addKillFeed(this.settings.nickname, `${targetObj.name} (FACA)`, isBackstab);
          this._updateHud();
        }
      } else if (this.mode === 'multiplayer' && targetObj) {
        this.sound.playKnifeSwing(true);
        this.network.sendShoot({
          origin: { x: this.camera.position.x, y: this.camera.position.y, z: this.camera.position.z },
          endPoint: { x: hitPoint.x, y: hitPoint.y, z: hitPoint.z },
          hitPlayerId: targetId,
          isKnife: true,
          isBackstab,
        });
      }
    } else {
      this.sound.playKnifeSwing(false);
    }
    this._updateHud();
  }

  // ==================== TIRO & HITSCAN ====================

  _handleShoot() {
    if (!this.weapon.triggerShot()) return;

    const spec = this.weapon.getActiveSpec();
    const pellets = spec.pellets || 1;
    const baseSpread = this.weapon.getCurrentSpread(
      this.player.getMoveSpeedRatio(),
      this.player.isSprinting,
      this.player.isCrouching,
      this.player.isGrounded,
      this.player.isSliding
    );

    this.player.addRecoilKick(spec);

    const eyePos = this.camera.position.clone();
    const rightVec = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
    const upVec = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion);
    const fwdVec = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const tracerStart = eyePos.clone().addScaledVector(rightVec, 0.22).addScaledVector(upVec, -0.14).addScaledVector(fwdVec, 0.5);

    const entityMeshes = [];
    if (this.mode === 'solo') {
      for (const bot of this.bots.values()) {
        if (bot.alive) entityMeshes.push(...bot.entity.hitboxMeshes);
      }
    } else if (this.mode === 'multiplayer') {
      for (const rp of this.remotePlayers.values()) {
        if (rp.alive) entityMeshes.push(...rp.entity.hitboxMeshes);
      }
    }

    const hitAny = new Map(); // entityId -> { zone, dmg, isHeadshot, endPoint }
    for (let p = 0; p < pellets; p++) {
      const cone = pellets > 1 ? (spec.pelletSpread || 0.065) : 0;
      const spread = baseSpread + cone;
      const sx = (Math.random() - 0.5) * 2 * spread;
      const sy = (Math.random() - 0.5) * 2 * spread;

      this.raycaster.setFromCamera(new THREE.Vector2(sx, sy), this.camera);
      this.raycaster.far = spec.range || GAME_CONFIG.weapon.range;

      const wallHits = this.raycaster.intersectObjects(this.arena.shootTargets, false);
      const wallDist = wallHits.length > 0 ? wallHits[0].distance : this.raycaster.far;
      let endPoint = wallHits.length > 0
        ? wallHits[0].point.clone()
        : eyePos.clone().add(this.raycaster.ray.direction.clone().multiplyScalar(this.raycaster.far));

      const enemyHits = this.raycaster.intersectObjects(entityMeshes, false);
      if (enemyHits.length > 0 && enemyHits[0].distance < wallDist) {
        const hit = enemyHits[0];
        endPoint = hit.point.clone();
        const hitEntityId = hit.object.userData.entityId;
        const zone = hit.object.userData.zone || (hit.object.userData.isHead ? 'head' : 'body');
        const isHeadshot = zone === 'head';
        const dmg = spec.damage?.[zone] ?? (isHeadshot ? 60 : 24);
        this._spawnImpactSparks(endPoint, isHeadshot ? 0xd94848 : 0xd99b38, pellets > 1 ? 3 : 8);

        const prev = hitAny.get(hitEntityId);
        if (prev) {
          prev.dmg += dmg;
          if (isHeadshot) prev.isHeadshot = true;
        } else {
          hitAny.set(hitEntityId, { zone, dmg, isHeadshot, endPoint });
        }
      } else if (wallHits.length > 0 && p < 3) {
        const surface = wallHits[0].object.userData?.surface || 'concrete';
        if (surface === 'dirt') this._spawnDustPuff(endPoint, 0xcab08c, 4, 0.22);
        else if (surface === 'wood') this._spawnImpactSparks(endPoint, 0x8f6b47, 4);
        else this._spawnDustPuff(endPoint, 0xb8aa98, 3, 0.16);
      }

      if (p < 4) {
        this._spawnTracer(tracerStart, endPoint, spec.id === 'shotgun' ? 0xffb347 : 0xffd166);
      }
    }

    for (const [hitEntityId, info] of hitAny.entries()) {
      if (this.mode === 'solo') {
        this._applyDamageToBot(hitEntityId, info.isHeadshot, info.dmg);
      } else if (this.mode === 'multiplayer') {
        this.network.sendShoot({
          origin: { x: tracerStart.x, y: tracerStart.y, z: tracerStart.z },
          endPoint: { x: info.endPoint.x, y: info.endPoint.y, z: info.endPoint.z },
          hitPlayerId: hitEntityId,
          isHeadshot: info.isHeadshot,
          weaponId: spec.id,
          damage: info.dmg,
        });
      }
    }

    if (this.mode === 'multiplayer' && hitAny.size === 0) {
      const farPt = eyePos.clone().addScaledVector(fwdVec, 60);
      this.network.sendShoot({
        origin: { x: tracerStart.x, y: tracerStart.y, z: tracerStart.z },
        endPoint: { x: farPt.x, y: farPt.y, z: farPt.z },
        hitPlayerId: null,
        weaponId: spec.id,
      });
    }

    this._updateHud();
  }

  _applyDamageToBot(botId, isHeadshot, overrideDmg = null) {
    const bot = this.bots.get(botId);
    if (!bot || !bot.alive) return;

    if (this.playerTeam !== 'none' && bot.team === this.playerTeam) return;

    const dmg = overrideDmg !== null ? overrideDmg : (isHeadshot ? GAME_CONFIG.weapon.headDamage : GAME_CONFIG.weapon.bodyDamage);
    bot.hp = Math.max(0, bot.hp - dmg);
    bot.entity.setHp(bot.hp);
    bot.entity.triggerHitFlash(isHeadshot);

    this._showHitmarker(isHeadshot);

    if (bot.hp <= 0) {
      bot.alive = false;
      bot.deaths += 1;
      bot.entity.setAlive(false);
      bot.respawnTimer = this.gameMode === 'bomb' ? 9999 : GAME_CONFIG.bots.respawnDelayMs / 1000;

      this.kills += 1;
      if (this.gameMode === 'team-bots' && this.playerTeam !== 'none') {
        this.teamScores[this.playerTeam] += 1;
        this._updateTeamBar();
      }
      this.sound.playKill();
      const wTag = this.weapon?.getActiveSpec?.()?.shortName || '';
      this._addKillFeed(this.settings.nickname, wTag ? `${bot.name} [${wTag}]` : bot.name, isHeadshot);
      this._updateHud();
    }
  }

  _applyDamageToLocalPlayer(damage, attackerName = 'Inimigo', isHeadshot = false, attackerPos = null, attackerId = null, attackerWeapon = '') {
    if (this.state === 'dead' || !this.player.alive) return;

    this.hp = Math.max(0, this.hp - damage);
    this.lastDamageOverlay = 0.72;
    this.sound.playDamage();

    if (attackerPos) {
      this._showDamageDirection(attackerPos);
    }

    this._updateHud();

    if (this.hp <= 0) {
      this.deaths += 1;
      this.player.alive = false;
      this.state = 'dead';
      this.mouseDownLeft = false;
      this.quickWeaponOpen = false;
      this.ui.quickWeaponModal?.classList.add('hidden');
      this.player.clearInput();
      document.exitPointerLock?.();

      const wLabel = WEAPONS[attackerWeapon]?.name || attackerWeapon || 'Arma Tática';
      this._addKillFeed(attackerName, this.settings.nickname, isHeadshot);
      this._startKillcam(attackerId, attackerName, wLabel, attackerPos, 5.0);
      this._updateHud();
    }
  }

  _startKillcam(killerId, killerName, killerWeapon, fallbackPos = null, durationSec = 5.0) {
    // Copia os últimos ~3s do histórico do assassino para mini-replay suave
    const rawHist = killerId && this.entityHistory.has(killerId)
      ? this.entityHistory.get(killerId).slice()
      : [];

    this.killcam = {
      active: true,
      timer: durationSec,
      totalSec: durationSec,
      elapsed: 0,
      killerId,
      killerName,
      killerWeapon,
      history: rawHist,
      fallbackPos: fallbackPos ? fallbackPos.clone() : this.player.position.clone(),
    };

    // Mostra faixa limpa de Killcam em vez de bloquear a tela inteira
    this.ui.deathScreen.classList.add('hidden');
    if (this.ui.kcKiller) this.ui.kcKiller.textContent = killerName;
    if (this.ui.kcWeapon) this.ui.kcWeapon.textContent = killerWeapon;
    if (this.ui.kcCountdown) this.ui.kcCountdown.textContent = String(Math.ceil(durationSec));
    this.ui.killcamBar?.classList.remove('hidden');

    if (this.respawnTimer) {
      clearInterval(this.respawnTimer);
      this.respawnTimer = null;
    }
  }

  _showDeathScreen(killerName, delaySec = 5.0) {
    this._startKillcam(null, killerName, 'Arma Tática', null, Math.max(5.0, delaySec));
  }

  respawnPlayer() {
    if (this.state !== 'dead') return;
    if (this.respawnTimer) {
      clearInterval(this.respawnTimer);
      this.respawnTimer = null;
    }

    if (this.mode === 'multiplayer') {
      this.network.requestRespawn();
      return;
    }

    // Nos modos em time (Team com Bots), renasce sempre na base fixa do próprio time
    const mapTeamBases = this.arena?.teamBases || TEAM_BASES;
    const mapSpawns = this.arena?.spawnPoints || SPAWN_POINTS;
    let bestSpawn = mapSpawns[0];
    if (this.playerTeam !== 'none' && mapTeamBases[this.playerTeam]) {
      bestSpawn = mapTeamBases[this.playerTeam][0];
    } else {
      let bestScore = -Infinity;
      for (const sp of mapSpawns) {
        let minDist = Infinity;
        for (const b of this.bots.values()) {
          if (!b.alive) continue;
          const d = Math.hypot(b.pos.x - sp.x, b.pos.z - sp.z);
          if (d < minDist) minDist = d;
        }
        if (minDist > bestScore) {
          bestScore = minDist;
          bestSpawn = sp;
        }
      }
    }

    this.hp = GAME_CONFIG.player.maxHp;
    this.fragCount = 1;
    this.tacticalCount = 1;
    this.flashOverlayAlpha = 0;
    this.killcam.active = false;
    this.ui.killcamBar?.classList.add('hidden');
    this._applyPendingWeaponIfAny();
    this.player.spawn(bestSpawn);
    this.weapon.resetAmmo();
    this._updateHud();

    this.ui.deathScreen.classList.add('hidden');
    this.state = 'playing';
    this._requestPointerLock();
  }

  // ==================== IA DOS BOTS (MÁQUINA DE ESTADOS / FSM) ====================

  _updateBots(dt) {
    if (this.mode !== 'solo' || !this.botAI) return;

    const playerAlive = this.player.alive && this.state === 'playing';
    const playerEye = this.player.getEyePosition();
    const isTeamMode = this.playerTeam !== 'none';

    for (const bot of this.bots.values()) {
      if (!bot.alive) {
        if (this.gameMode !== 'bomb') {
          bot.respawnTimer -= dt;
          if (bot.respawnTimer <= 0) {
            const sp = bot.spawnPoint || SPAWN_POINTS[Math.floor(Math.random() * SPAWN_POINTS.length)];
            bot.pos.set(sp.x, sp.y, sp.z);
            bot.hp = 100;
            bot.alive = true;
            bot.entity.setState(sp.x, sp.y, sp.z, sp.yaw, true);
            bot.entity.setAlive(true);
            this.botAI.initBotState(bot);
          }
        }
        continue;
      }

      // Atordoado por flashbang
      if (bot.blindTimer > 0) {
        bot.blindTimer = Math.max(0, bot.blindTimer - dt);
        bot.entity.update(dt, false);
        continue;
      }

      // Constrói lista de alvos inimigos válida (respeitando times e fumaça!)
      const botEyeTmp = new THREE.Vector3(bot.pos.x, bot.pos.y + (bot.isCrouching ? 1.15 : 1.55), bot.pos.z);
      const enemies = [];
      if (playerAlive && (!isTeamMode || bot.team !== this.playerTeam)) {
        if (!this.grenades?.isSmokeBlocking(botEyeTmp, playerEye)) {
          enemies.push({
            kind: 'player',
            id: 'self',
            alive: true,
            pos: this.player.position,
            eyePos: playerEye,
          });
        }
      }
      for (const other of this.bots.values()) {
        if (other.id === bot.id || !other.alive) continue;
        if (isTeamMode && other.team === bot.team) continue;
        const otherEye = new THREE.Vector3(other.pos.x, other.pos.y + (other.isCrouching ? 1.15 : 1.55), other.pos.z);
        if (this.grenades?.isSmokeBlocking(botEyeTmp, otherEye)) continue;
        enemies.push({
          kind: 'bot',
          id: other.id,
          botRef: other,
          alive: true,
          pos: other.pos,
          eyePos: otherEye,
        });
      }

      const fireEvent = this.botAI.updateBot(bot, dt, enemies, {
        mode: this.gameMode,
        bombPlanted: this.bombPlanted,
        bombPos: this.bombPos,
      });

      if (fireEvent) {
        this._resolveBotFire(fireEvent);
      }
    }
  }

  _resolveBotFire({ bot, botEye, dir, target }) {
    bot.entity.triggerMuzzleFlash();
    bot.shotsFired = (bot.shotsFired || 0) + 1;
    // Simula recarga visual a cada 6 disparos do NPC
    if (bot.shotsFired % 6 === 0) {
      bot.fireCooldown = 1.35;
      bot.entity.triggerReload?.(1.1);
    }
    const muzzle = bot.entity.getMuzzleWorldPosition();
    const endPoint = botEye.clone().addScaledVector(dir, 36);
    this._spawnTracer(muzzle, endPoint, bot.team === 'blue' ? 0x6ea8d4 : 0xf08c7a);

    const distToPlayer = botEye.distanceTo(this.player.getEyePosition());
    this.sound.playShot(Math.max(0.14, 1 - distToPlayer / 45), bot.weaponId || 'rifle');

    const ray = new THREE.Ray(botEye, dir);
    const closest = new THREE.Vector3();
    ray.closestPointToPoint(target.eyePos, closest);
    const missDist = closest.distanceTo(target.eyePos);

    if (missDist < 0.56 && this.botAI.hasLineOfSight(botEye, target.eyePos)) {
      if (target.kind === 'player') {
        this._applyDamageToLocalPlayer(bot.diff.damage, bot.name, false, bot.pos, bot.id, bot.weaponId || 'rifle');
      } else if (target.botRef && target.botRef.alive) {
        const victim = target.botRef;
        victim.hp = Math.max(0, victim.hp - bot.diff.damage);
        victim.entity.setHp(victim.hp);
        victim.entity.triggerHitFlash();
        if (victim.hp <= 0) {
          victim.alive = false;
          victim.deaths += 1;
          victim.entity.setAlive(false);
          victim.respawnTimer = this.gameMode === 'bomb' ? 9999 : GAME_CONFIG.bots.respawnDelayMs / 1000;
          bot.kills += 1;
          if (this.gameMode === 'team-bots' && bot.team !== 'none') {
            this.teamScores[bot.team] += 1;
            this._updateTeamBar();
          }
          this._addKillFeed(bot.name, victim.name, false);
        }
      }
    }
  }

  _updateBombMode(dt) {
    if (this.mode !== 'solo' || this.gameMode !== 'bomb') return;

    if (this.roundEnded) {
      this.roundEndDelay -= dt;
      if (this.roundEndDelay <= 0) {
        if (this.matchFinished) {
          this.returnToMenu();
        } else {
          this._resetBombRound();
        }
      }
      return;
    }

    // Checa eliminação de time
    const blueBotsAlive = Array.from(this.bots.values()).some((b) => b.alive && b.team === 'blue');
    const redBotsAlive = Array.from(this.bots.values()).some((b) => b.alive && b.team === 'red');
    const blueAlive = blueBotsAlive || (this.playerTeam === 'blue' && this.player.alive);
    const redAlive = redBotsAlive || (this.playerTeam === 'red' && this.player.alive);

    if (!redAlive && !this.bombPlanted) {
      this._finishBombRound('blue', 'Time Terracota eliminado');
      return;
    }
    if (!blueAlive) {
      this._finishBombRound('red', 'Time Azul eliminado');
      return;
    }

    if (this.bombPlanted) {
      this.bombTimer -= dt;
      const urgency = 1 - Math.max(0, this.bombTimer / 35);
      this.bombBeepCooldown -= dt;
      if (this.bombBeepCooldown <= 0) {
        this.bombBeepCooldown = Math.max(0.14, 1.05 - urgency * 0.9);
        this.bombBlink = !this.bombBlink;
        this.sound.playBombBeep(urgency);
      }
      this.arena.setBombProp(true, this.bombPos, this.bombBlink);
      this._updateTeamBar();

      if (this.bombTimer <= 0) {
        this.sound.playExplosion();
        this._spawnDustPuff(this.bombPos, 0xcab08c, 16, 0.55);
        this.arena.setBombProp(false);
        this._finishBombRound('red', 'A bomba detonou!');
        return;
      }
    } else {
      this.roundTimer -= dt;
      this._updateTeamBar();
      if (this.roundTimer <= 0) {
        this._finishBombRound('blue', 'Tempo esgotado — Defesa venceu');
        return;
      }
    }

    // Interação com tecla X para plantar (Terracota) / desarmar (Azul)
    let promptText = null;
    if (this.player.alive && this.state === 'playing') {
      const pPos = this.player.position;
      if (!this.bombPlanted && this.playerTeam === 'red') {
        const activeSites = this.arena?.bombSites || BOMB_SITES;
        const insideSite = Object.values(activeSites).find(
          (s) => Math.hypot(pPos.x - s.x, pPos.z - s.z) <= s.radius
        );
        if (insideSite) promptText = `Segure <kbd>X</kbd> para plantar em <strong>${insideSite.label}</strong>`;
      } else if (this.bombPlanted && this.playerTeam === 'blue' && this.bombPos) {
        if (Math.hypot(pPos.x - this.bombPos.x, pPos.z - this.bombPos.z) <= 2.6) {
          promptText = 'Segure <kbd>X</kbd> para desarmar a bomba';
        }
      }
    }

    if (promptText) {
      this.ui.bombActionLabel.innerHTML = promptText;
      this.ui.bombActionWrap.classList.remove('hidden');
      if (this.player.keys.has('KeyX')) {
        this.bombActionProgress = Math.min(1, this.bombActionProgress + dt / 2.6);
        this.ui.bombProgressFill.style.width = `${this.bombActionProgress * 100}%`;
        if (this.bombActionProgress >= 1) {
          this.bombActionProgress = 0;
          if (!this.bombPlanted) {
            this.bombPlanted = true;
            this.bombPos = this.player.position.clone();
            this.bombTimer = 35;
            this.arena.setBombProp(true, this.bombPos, true);
            this.sound.playBombPlanted();
            this._showToast('Bomba plantada! (35s)');
          } else {
            this.sound.playBombDefused();
            this.arena.setBombProp(false);
            this._finishBombRound('blue', 'Bomba desarmada!');
          }
        }
      } else {
        this.bombActionProgress = Math.max(0, this.bombActionProgress - dt * 2.5);
        this.ui.bombProgressFill.style.width = `${this.bombActionProgress * 100}%`;
      }
    } else {
      this.bombActionProgress = 0;
      this.ui.bombActionWrap.classList.add('hidden');
    }
  }

  // ==================== MULTIPLAYER (SOCKET.IO) ====================

  _ensureOnline() {
    if (!this.network?.connected) {
      this._showMpError('Servidor offline. Inicie o servidor Node.js com "npm start".');
      return false;
    }
    this.ui.mpErrorBanner.classList.add('hidden');
    return true;
  }

  _handleNetworkStatus(status) {
    const badge = this.ui.mpStatusBadge;
    badge.classList.remove('online', 'offline');
    if (status === 'online') {
      badge.textContent = 'ONLINE';
      badge.classList.add('online');
      this.ui.mpOfflineBanner.classList.add('hidden');
    } else {
      badge.textContent = 'OFFLINE';
      badge.classList.add('offline');
      this.ui.mpOfflineBanner.classList.remove('hidden');
    }
  }

  _showMpError(msg) {
    this.ui.mpErrorBanner.textContent = msg;
    this.ui.mpErrorBanner.classList.remove('hidden');
  }

  _renderRoomsList(rooms) {
    if (!rooms || rooms.length === 0) {
      this.ui.roomsList.innerHTML =
        '<div class="rooms-empty">Nenhuma sala ativa no momento. Crie uma ou use o Lobby Automático!</div>';
      return;
    }

    this.ui.roomsList.innerHTML = '';
    for (const room of rooms) {
      const row = document.createElement('div');
      row.className = 'room-item';
      row.innerHTML = `
        <div>
          <span class="room-item-code">${room.code}</span>
          <span class="room-item-count">${(room.mode || 'ffa').toUpperCase()} • ${room.players}/${room.maxPlayers} jogadores</span>
        </div>
        <button class="btn btn-secondary" ${room.isOpen ? '' : 'disabled'}>
          ${room.isOpen ? 'ENTRAR' : 'CHEIA'}
        </button>
      `;
      row.querySelector('button').addEventListener('click', () => {
        if (!this._ensureOnline()) return;
        this.network.joinRoom(room.code, this.settings.nickname, this.settings.preferredTeam);
      });
      this.ui.roomsList.appendChild(row);
    }
  }

  async _handleRoomJoined(data) {
    this._clearEntities();
    this.mode = 'multiplayer';
    this.kills = 0;
    this.deaths = 0;
    this.hp = GAME_CONFIG.player.maxHp;

    this.ui.modeBadge.textContent = `PVP • ${(data.mode || 'ffa').toUpperCase()}`;
    this.gameMode = data.mode || 'ffa';
    this.playerTeam = data.team || 'none';
    this.weapon.setTeamColor(this.playerTeam);
    this.arena.setBombSitesVisible(this.gameMode === 'bomb');
    this.ui.scoreBlue.classList.toggle('hidden', this.gameMode === 'ffa');
    this.ui.scoreRed.classList.toggle('hidden', this.gameMode === 'ffa');
    this.matchTimer = 300;
    this._updateTeamBar();
    this.ui.roomCode.textContent = data.code;
    this.ui.roomPill.classList.remove('hidden');
    this.ui.pingPill.classList.remove('hidden');
    this.ui.killfeed.innerHTML = '';

    this.player.spawn(data.spawn);
    this.weapon.resetAmmo();
    this._updateHud();

    for (const p of data.players) {
      if (p.id !== data.selfId) {
        await this._addRemotePlayer(p);
      }
    }

    this._openPrematchScreen({
      type: 'mp',
      mode: data.mode || 'ffa',
      team: data.team || 'none',
      players: data.players || [],
    });
    this._showToast(`Entrou na sala ${data.code}`);
  }

  async _addRemotePlayer(p) {
    if (this.remotePlayers.has(p.id)) return;
    const isAlly = this.gameMode !== 'ffa' && this.playerTeam !== 'none' && p.team === this.playerTeam;
    const color =
      this.gameMode !== 'ffa' && TEAM_COLORS[p.team]
        ? TEAM_COLORS[p.team]
        : p.color || '#3e6685';
    const entity = new CharacterEntity(p.id, p.name, color, this.assetLoader, {
      isAlly,
      team: p.team || 'none',
    });
    await entity.init(this.scene);
    entity.setState(p.x, p.y, p.z, p.yaw, p.moving);
    entity.setHp(p.hp);
    entity.setAlive(p.alive);

    this.remotePlayers.set(p.id, {
      id: p.id,
      name: p.name,
      team: p.team || 'none',
      kills: p.kills || 0,
      deaths: p.deaths || 0,
      alive: p.alive,
      entity,
    });
  }

  _handleRemotePlayerJoined(p) {
    if (p.id === this.network.selfId) return;
    this._addRemotePlayer(p);
    this._showToast(`${p.name} entrou na sala`);
  }

  _handleRemotePlayerLeft(info) {
    const rp = this.remotePlayers.get(info.id);
    if (rp) {
      rp.entity.dispose(this.scene);
      this.remotePlayers.delete(info.id);
      this._showToast(`${info.name} saiu`);
    }
  }

  _handlePlayersUpdate(players) {
    for (const p of players) {
      if (p.id === this.network.selfId) {
        this.kills = p.kills;
        this.deaths = p.deaths;
        continue;
      }
      const rp = this.remotePlayers.get(p.id);
      if (rp) {
        rp.name = p.name;
        rp.kills = p.kills;
        rp.deaths = p.deaths;
        rp.alive = p.alive;
        rp.entity.setAlive(p.alive);
        rp.entity.setHp(p.hp);
        rp.entity.setCrouching?.(Boolean(p.crouching));
        rp.entity.setSliding?.(Boolean(p.sliding));
        if (p.weapon) rp.entity.setEquippedWeapon?.(p.weapon, p.skin || 'matte_black');
        rp.entity.setNetworkTarget(p.x, p.y, p.z, p.yaw, p.moving);
      }
    }
    this._updateTeamBar();
    if (this.scoreboardOpen) this._renderScoreboard();
  }

  _handleRemoteShot(data) {
    const rp = this.remotePlayers.get(data.id);
    if (rp) {
      rp.entity.triggerMuzzleFlash();
      const dist = rp.entity.root.position.distanceTo(this.camera.position);
      this.sound.playShot(Math.max(0.15, 1 - dist / 45), data.weaponId || 'rifle');
    }
    if (data.origin && data.endPoint) {
      this._spawnTracer(
        new THREE.Vector3(data.origin.x, data.origin.y, data.origin.z),
        new THREE.Vector3(data.endPoint.x, data.endPoint.y, data.endPoint.z),
        0x38bdf8
      );
    }
  }

  _handleRemoteHit(data) {
    if (data.attackerId === this.network.selfId) {
      this._showHitmarker(data.isHeadshot);
    }
    if (data.targetId === this.network.selfId) {
      const attackerRp = this.remotePlayers.get(data.attackerId);
      if (attackerRp) {
        this._showDamageDirection(attackerRp.entity.root.position);
      }
      this.hp = data.remainingHp;
      this.lastDamageOverlay = 0.72;
      this.sound.playDamage();
      this._updateHud();
    } else {
      const rp = this.remotePlayers.get(data.targetId);
      if (rp) {
        rp.entity.setHp(data.remainingHp);
        rp.entity.triggerHitFlash();
      }
    }
  }

  _handleRemoteKilled(data) {
    this._addKillFeed(data.killerName, data.victimName, data.isHeadshot);
    if (data.killerId === this.network.selfId) {
      this.kills = data.killerKills;
      this.sound.playKill();
    }
    if (data.victimId === this.network.selfId) {
      this.deaths = data.victimDeaths;
      this.hp = 0;
      this.player.alive = false;
      this.state = 'dead';
      this.mouseDownLeft = false;
      this.quickWeaponOpen = false;
      this.ui.quickWeaponModal?.classList.add('hidden');
      this.player.clearInput();
      document.exitPointerLock?.();
      const killerRp = this.remotePlayers.get(data.killerId);
      const kw = killerRp?.entity?.equippedWeaponId || 'rifle';
      this._startKillcam(data.killerId, data.killerName, WEAPONS[kw]?.name || kw, killerRp?.entity?.root?.position || null, 5.0);
    } else {
      const rp = this.remotePlayers.get(data.victimId);
      if (rp) {
        rp.alive = false;
        rp.entity.setAlive(false);
      }
    }
    this._updateHud();
  }

  _handleRemoteRespawned(data) {
    if (data.player.id === this.network.selfId) {
      this.hp = GAME_CONFIG.player.maxHp;
      this.killcam.active = false;
      this.ui.killcamBar?.classList.add('hidden');
      this._applyPendingWeaponIfAny();
      this.player.spawn(data.spawn);
      this.weapon.resetAmmo();
      this._updateHud();
      this.ui.deathScreen.classList.add('hidden');
      this.state = 'playing';
      this._requestPointerLock();
    } else {
      const rp = this.remotePlayers.get(data.player.id);
      if (rp) {
        rp.alive = true;
        rp.entity.setState(data.spawn.x, data.spawn.y, data.spawn.z, data.spawn.yaw, false);
        rp.entity.setAlive(true);
      }
    }
  }

  // ==================== EFEITOS VISUAIS & HUD ====================

  _spawnTracer(start, end, color = 0xffd166) {
    const tracer = this.freeTracers.pop();
    if (!tracer) return;
    const position = tracer.mesh.geometry.attributes.position;
    position.setXYZ(0, start.x, start.y, start.z);
    position.setXYZ(1, end.x, end.y, end.z);
    position.needsUpdate = true;
    tracer.mesh.material.color.set(color);
    tracer.mesh.material.opacity = 0.9;
    tracer.life = tracer.maxLife;
    this.scene.add(tracer.mesh);
    this.tracers.push(tracer);
  }

  _spawnImpactSparks(point, color = 0xfbbf24, count = 7) {
    if (!this.particlesEnabled) return;
    for (let i = 0; i < count && this.freeParticles.length; i++) {
      const p = this.freeParticles.pop();
      p.mesh.material.color.set(color);
      p.mesh.material.opacity = 1;
      p.mesh.position.copy(point);
      p.vel.set((Math.random() - 0.5) * 7, Math.random() * 5 + 1, (Math.random() - 0.5) * 7);
      p.life = 0.28 + Math.random() * 0.16;
      this.scene.add(p.mesh);
      this.particles.push(p);
    }
  }

  _spawnDustPuff(point, color = 0xcab08c, count = 4, size = 0.22) {
    if (!this.particlesEnabled) return;
    for (let i = 0; i < count && this.freeDust.length; i++) {
      const p = this.freeDust.pop();
      p.mesh.material.color.set(color);
      p.mesh.material.opacity = p.baseOpacity;
      p.mesh.scale.setScalar(size * (0.65 + Math.random() * 0.5));
      p.mesh.position.set(
        point.x + (Math.random() - 0.5) * 0.22,
        point.y + 0.08 + Math.random() * 0.08,
        point.z + (Math.random() - 0.5) * 0.22
      );
      p.vel.set((Math.random() - 0.5) * 1.4, 0.55 + Math.random() * 1.1, (Math.random() - 0.5) * 1.4);
      p.life = 0.45 + Math.random() * 0.25;
      this.scene.add(p.mesh);
      this.particles.push(p);
    }
  }

  _updateEffects(dt) {
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.life -= dt;
      if (t.life <= 0) {
        this.scene.remove(t.mesh);
        this.freeTracers.push(t);
        this.tracers.splice(i, 1);
      } else {
        t.mesh.material.opacity = t.life / t.maxLife;
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        (p.grow ? this.freeDust : this.freeParticles).push(p);
        this.particles.splice(i, 1);
      } else {
        const ratio = p.life / p.maxLife;
        if (p.grow) {
          p.vel.y -= 0.4 * dt;
          p.mesh.position.addScaledVector(p.vel, dt);
          p.mesh.scale.multiplyScalar(1 + dt * 1.8);
          p.mesh.material.opacity = ratio * (p.baseOpacity || 0.5);
        } else {
          p.vel.y -= 16 * dt;
          p.mesh.position.addScaledVector(p.vel, dt);
          p.mesh.material.opacity = ratio;
        }
      }
    }
  }

  _showDamageDirection(attackerPos) {
    const toAtkX = attackerPos.x - this.player.position.x;
    const toAtkZ = attackerPos.z - this.player.position.z;
    const fwdX = -Math.sin(this.player.yaw);
    const fwdZ = -Math.cos(this.player.yaw);
    const rightX = Math.cos(this.player.yaw);
    const rightZ = -Math.sin(this.player.yaw);
    const dotF = toAtkX * fwdX + toAtkZ * fwdZ;
    const dotR = toAtkX * rightX + toAtkZ * rightZ;
    this.damageIndicatorAngle = Math.atan2(dotR, dotF) * (180 / Math.PI);
    this.damageIndicatorTimer = 0.85;
    this.ui.damageIndicator.style.transform = `translate(-50%, -50%) rotate(${this.damageIndicatorAngle}deg)`;
    this.ui.damageIndicator.style.opacity = '1';
  }

  _showHitmarker(isHeadshot = false) {
    this.sound.playHitmarker(isHeadshot);
    this.hitmarkerTimer = isHeadshot ? 0.24 : 0.15;
    this.ui.hitmarker.classList.add('active');
    this.ui.hitmarker.classList.toggle('headshot', isHeadshot);
    this.ui.hsBadge.classList.toggle('hidden', !isHeadshot);
  }

  _addKillFeed(killer, victim, isHeadshot = false) {
    const el = document.createElement('div');
    el.className = `kill-item${isHeadshot ? ' hs' : ''}`;
    el.textContent = `${killer} ${isHeadshot ? '✦ HS' : '⌖'} ${victim}`;
    this.ui.killfeed.prepend(el);
    while (this.ui.killfeed.children.length > 5) {
      this.ui.killfeed.lastChild.remove();
    }
    setTimeout(() => el.remove(), 4800);
  }

  _showToast(msg) {
    this.ui.toast.textContent = msg;
    this.ui.toast.classList.remove('hidden');
    clearTimeout(this._toastTimeout);
    this._toastTimeout = setTimeout(() => {
      this.ui.toast.classList.add('hidden');
    }, 2400);
  }

  _updateHud() {
    this.ui.hpNum.textContent = String(this.hp);
    this.ui.hpFill.style.width = `${Math.max(0, Math.min(100, this.hp))}%`;
    this.ui.hpFill.style.background =
      this.hp > 55 ? '#ecf3f4' : this.hp > 25 ? '#ffc05a' : '#ff695f';

    this.ui.kills.textContent = String(this.kills);
    this.ui.deaths.textContent = String(this.deaths);

    if (this.weapon) {
      const spec = this.weapon.getActiveSpec();
      const isKnife = this.weapon.activeWeapon === 'knife';
      const isPistol = this.weapon.activeWeapon === 'pistol';
      this.ui.iconPistol.classList.toggle('hidden', !isPistol);
      this.ui.iconLong.classList.toggle('hidden', isKnife || isPistol);
      this.ui.iconKnife?.classList.toggle('hidden', !isKnife);
      this.ui.ammoRowMin?.classList.toggle('hidden', isKnife);
      this.ui.ammo.textContent = String(this.weapon.ammo);
      this.ui.reserve.textContent = String(this.weapon.reserve);
      this.ui.ammo.classList.toggle('low', this.weapon.ammo <= Math.max(3, Math.floor((spec.magSize || 12) * 0.2)));
      if (this.ui.hudWeaponName) this.ui.hudWeaponName.textContent = spec.shortName || spec.name;
      if (this.ui.pendingWeaponBadge && this.ui.pendingWeaponName) {
        const hasPend = Boolean(this.pendingWeapon);
        this.ui.pendingWeaponBadge.classList.toggle('hidden', !hasPend);
        if (hasPend) {
          this.ui.pendingWeaponName.textContent = WEAPONS[this.pendingWeapon]?.shortName || this.pendingWeapon;
        }
      }

      // Atualiza barra de slots
      const lo = this.settings.loadout || DEFAULT_LOADOUT;
      if (this.ui.slotPrimaryLabel) this.ui.slotPrimaryLabel.textContent = WEAPONS[lo.primary]?.shortName || 'M4-T';
      if (this.ui.slotSecondaryLabel) this.ui.slotSecondaryLabel.textContent = WEAPONS[lo.secondary]?.shortName || 'G19';
      this.ui.slotPrimary?.classList.toggle('active', this.weapon.activeSlot === 'primary');
      this.ui.slotSecondary?.classList.toggle('active', this.weapon.activeSlot === 'secondary');
      this.ui.slotKnife?.classList.toggle('active', this.weapon.activeSlot === 'knife');
      if (this.ui.hudFragCount) this.ui.hudFragCount.textContent = String(this.fragCount);
      this.ui.slotFrag?.classList.toggle('empty', this.fragCount <= 0);
      if (this.ui.slotTacticalLabel) {
        const tLabel = GRENADES[lo.tactical || 'flash']?.shortName || 'FLASH';
        this.ui.slotTacticalLabel.innerHTML = `${tLabel} ×<b id="hud-tactical-count">${this.tacticalCount}</b>`;
      }
      this.ui.slotTactical?.classList.toggle('empty', this.tacticalCount <= 0);

      this.ui.reloadPrompt.classList.toggle(
        'hidden',
        !(
          !isKnife &&
          this.weapon.ammo === 0 &&
          this.weapon.reserve > 0 &&
          !this.weapon.isReloading &&
          this.state === 'playing'
        )
      );
      this.ui.reloadBarWrap.classList.toggle('hidden', !this.weapon.isReloading);
      if (this.weapon.isReloading) {
        this.ui.reloadBarFill.style.width = `${this.weapon.getReloadProgress() * 100}%`;
      }
    }
  }

  _renderScoreboard() {
    const rows = [
      {
        name: this.settings.nickname,
        type: 'VOCÊ',
        kills: this.kills,
        deaths: this.deaths,
        isSelf: true,
      },
    ];

    if (this.mode === 'solo') {
      for (const b of this.bots.values()) {
        const typeLabel =
          this.playerTeam === 'none'
            ? 'BOT'
            : b.team === this.playerTeam
            ? 'ALIADO'
            : 'INIMIGO';
        rows.push({
          name: b.name,
          type: typeLabel,
          kills: b.kills,
          deaths: b.deaths,
          isSelf: false,
        });
      }
      this.ui.sbMeta.textContent =
        this.gameMode === 'bomb'
          ? `BOMBA • AZUL ${this.teamScores.blue} × ${this.teamScores.red} VERM`
          : this.gameMode === 'team-bots'
          ? `3V3 • AZUL ${this.teamScores.blue} × ${this.teamScores.red} VERM`
          : `FFA • ${this.bots.size} BOTS`;
    } else if (this.mode === 'multiplayer') {
      for (const rp of this.remotePlayers.values()) {
        rows.push({
          name: rp.name,
          type: 'PVP',
          kills: rp.kills,
          deaths: rp.deaths,
          isSelf: false,
        });
      }
      this.ui.sbMeta.textContent = `SALA ${this.network.roomCode || ''} • ${this.network.pingMs} ms`;
    }

    rows.sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
    this.ui.sbBody.innerHTML = '';
    for (const r of rows) {
      const kd = r.deaths === 0 ? r.kills.toFixed(1) : (r.kills / r.deaths).toFixed(2);
      const tr = document.createElement('tr');
      if (r.isSelf) tr.className = 'is-self';
      tr.innerHTML = `
        <td>${r.name}</td>
        <td>${r.type}</td>
        <td>${r.kills}</td>
        <td>${r.deaths}</td>
        <td>${kd}</td>
      `;
      this.ui.sbBody.appendChild(tr);
    }
  }

  // ==================== GAME LOOP ====================

  animate() {
    requestAnimationFrame(() => this.animate());
    const limit = Number(this.settings.graphics?.fpsLimit || 0);
    if (limit > 0) {
      const now = performance.now();
      const minInterval = 1000 / limit;
      if (now - this._lastFrameMs < minInterval - 0.5) return;
      this._lastFrameMs = now;
    }
    const dt = Math.min(0.05, this.clock.getDelta());

    this.menuOperator.root.visible = this.state === 'menu';
    if (this.state === 'menu') {
      this.menuIdleTime += dt;
      this.menuOperator.root.position.set(0, 1.8, 0.35);
      this.menuOperator.root.rotation.y = 2.76 + Math.sin(this.menuIdleTime * 0.55) * 0.025;
      this.menuOperator.update(dt);
      // Respiração sutil mantendo os pés firmes no chão
      if (this.menuOperator.model) {
        const baseY = this.menuOperator.model.userData.baseScaleY ?? this.menuOperator.model.scale.y;
        this.menuOperator.model.scale.y = baseY * (1 + Math.sin(this.menuIdleTime * 1.65) * 0.007);
      }
      // Micro-movimento suave de câmera (viva, sem tontear)
      this.menuCamera.position.x = Math.sin(this.menuIdleTime * 0.38) * 0.06;
      this.menuCamera.position.y = 2.86 + Math.sin(this.menuIdleTime * 0.72) * 0.015;
      this.menuCamera.lookAt(0, 2.70, 0.35);
      this.worldEffects.render(this.scene, this.menuCamera, this.arena, dt, false);
      return;
    }

    const active = this.state === 'playing';
    if (this.quickWeaponOpen) this.player.keys.clear();
    this.player?.update(dt, active);

    // Tiro automático contínuo (M4-T, AK-47, MPX-9) segurando botão esquerdo!
    if (active && this.mouseDownLeft && this.isPointerLocked && this.weapon?.getActiveSpec?.().auto) {
      this._handleShoot();
    }

    // Levanta poeira mais densa durante o SLIDE ou corrida
    if (active && this.player.isGrounded && this.player.isMoving) {
      this.footDustTimer -= dt;
      if (this.footDustTimer <= 0) {
        this.footDustTimer = this.player.isSliding ? 0.05 : this.player.isSprinting ? 0.14 : 0.26;
        this._spawnDustPuff(
          new THREE.Vector3(this.player.position.x, this.player.position.y + 0.05, this.player.position.z),
          0xcab08c,
          this.player.isSliding ? 3 : this.player.isSprinting ? 2 : 1,
          this.player.isSliding ? 0.28 : this.player.isSprinting ? 0.22 : 0.16
        );
      }
    }

    // Envia estado local ao servidor multiplayer (inclui arma, skin e slide!)
    if (this.mode === 'multiplayer' && active && this.player.alive) {
      this.network.sendPlayerState({
        x: this.player.position.x,
        y: this.player.position.y,
        z: this.player.position.z,
        yaw: this.player.yaw,
        pitch: this.player.pitch,
        moving: this.player.isMoving,
        crouching: this.player.isCrouching,
        sliding: this.player.isSliding,
        weapon: this.weapon?.activeWeapon || 'rifle',
        skin: this.settings.loadout?.skin || 'matte_black',
      });
    }

    // Atualiza bots (solo) ou interpola jogadores remotos (multiplayer) + grava histórico da killcam
    if (this.mode === 'solo') {
      this._updateBots(dt);
      this._updateBombMode(dt);
    } else if (this.mode === 'multiplayer') {
      for (const rp of this.remotePlayers.values()) {
        rp.entity.update(dt, true);
      }
    }
    if (this.state === 'playing' || this.state === 'dead') {
      this._recordEntityHistory(dt);
    }

    // Câmera de Morte / Killcam (5 segundos) com mini-replay dos últimos segundos do assassino
    if (this.state === 'dead' && this.killcam.active) {
      const kc = this.killcam;
      kc.elapsed += dt;
      kc.timer = Math.max(0, kc.timer - dt);
      if (this.ui.kcCountdown) {
        this.ui.kcCountdown.textContent = String(Math.max(1, Math.ceil(kc.timer)));
      }

      let targetPos = kc.fallbackPos ? kc.fallbackPos.clone() : this.player.position.clone();
      let targetYaw = this.player.yaw;
      const liveBot = this.mode === 'solo' && kc.killerId ? this.bots.get(kc.killerId) : null;
      const liveRp = this.mode === 'multiplayer' && kc.killerId ? this.remotePlayers.get(kc.killerId) : null;

      // Primeiros 2.2s: mini-replay da trajetória gravada do assassino
      if (kc.history.length >= 2 && kc.elapsed < 2.2) {
        const k = Math.min(1, kc.elapsed / 2.2);
        const fIdx = k * (kc.history.length - 1);
        const i0 = Math.floor(fIdx);
        const i1 = Math.min(kc.history.length - 1, i0 + 1);
        const frac = fIdx - i0;
        const a = kc.history[i0];
        const b = kc.history[i1];
        targetPos.set(
          a.x + (b.x - a.x) * frac,
          a.y + (b.y - a.y) * frac,
          a.z + (b.z - a.z) * frac
        );
        targetYaw = a.yaw + (b.yaw - a.yaw) * frac;
      } else if (liveBot && liveBot.alive) {
        targetPos.copy(liveBot.pos);
        targetYaw = liveBot.yaw;
      } else if (liveRp && liveRp.alive) {
        targetPos.copy(liveRp.entity.root.position);
        targetYaw = liveRp.entity.root.rotation.y;
      } else {
        targetYaw = kc.elapsed * 0.7;
      }

      const backDist = 3.2;
      const desiredCam = new THREE.Vector3(
        targetPos.x + Math.sin(targetYaw) * backDist,
        targetPos.y + 2.15,
        targetPos.z + Math.cos(targetYaw) * backDist
      );
      this.camera.position.lerp(desiredCam, Math.min(1, dt * 7.5));
      this.camera.lookAt(targetPos.x, targetPos.y + 1.35, targetPos.z);

      if (kc.timer <= 0) {
        kc.active = false;
        this.ui.killcamBar?.classList.add('hidden');
        this.respawnPlayer();
      }
    }

    // Atualiza cronômetro geral nos modos sem rodada
    if (this.gameMode !== 'bomb' && this.state === 'playing') {
      this.matchTimer = Math.max(0, this.matchTimer - dt);
      this._updateTeamBar();
    }

    // Atualiza arma (inclui ADS, strafe tilt e slide tilt)
    if (this.weapon) {
      this.weapon.update(
        dt,
        active ? this.player.getMoveSpeedRatio() : 0,
        active && this.player.isSprinting,
        this.player.isGrounded,
        active ? this.player.strafeInput : 0,
        active && this.player.isSliding,
        this.player.leanAmount
      );
      if (this.weapon.isReloading) {
        this._updateHud();
      }

      // Crosshair dinâmico expandindo/fechando com o spread e desaparecendo suavemente no ADS
      if (active && this.ui.crosshair) {
        const spread = this.weapon.getCurrentSpread(
          this.player.getMoveSpeedRatio(),
          this.player.isSprinting,
          this.player.isCrouching,
          this.player.isGrounded,
          this.player.isSliding
        );
        const gap = Math.max(0, Math.min(20, Math.round(spread * 290)));
        this.ui.chTop.style.transform = `translateY(${-gap}px)`;
        this.ui.chBottom.style.transform = `translateY(${gap}px)`;
        this.ui.chLeft.style.transform = `translateX(${-gap}px)`;
        this.ui.chRight.style.transform = `translateX(${gap}px)`;
        this.ui.crosshair.style.opacity = String(
          this.weapon.activeWeapon === 'knife' ? 0.45 : Math.max(0, 1 - this.weapon.adsAmount * 1.15)
        );
        this.ui.adsBadge?.classList.toggle('hidden', this.weapon.adsAmount < 0.35);
      }
    }

    // Atualiza granadas e flashbang whiteout
    this.grenades?.update(dt);
    if (this.flashOverlayAlpha > 0) {
      this.flashOverlayAlpha = Math.max(0, this.flashOverlayAlpha - dt * 0.65);
      if (this.ui.flashOverlay) {
        this.ui.flashOverlay.style.opacity = String(Math.min(1, this.flashOverlayAlpha));
      }
    }

    // Ícone de postura (Em pé / Agachado / Inclinado Q/E)
    if (active && this.ui.postureBox && this.player) {
      const crouching = this.player.isCrouching;
      const lean = this.player.leanAmount;
      this.ui.postureBox.classList.toggle('crouching', crouching);
      const scaleY = crouching ? 0.72 : 1.0;
      const tiltDeg = lean * 18;
      this.ui.postureSvg.style.transform = `rotate(${tiltDeg}deg) scaleY(${scaleY})`;
      if (Math.abs(lean) > 0.35) {
        this.ui.postureLabel.textContent = lean < 0 ? 'INCL. E' : 'INCL. D';
      } else {
        this.ui.postureLabel.textContent = crouching ? 'AGACH.' : 'EM PÉ';
      }
    }

    // Indicador direcional de dano
    if (this.damageIndicatorTimer > 0) {
      this.damageIndicatorTimer -= dt;
      this.ui.damageIndicator.style.opacity = String(Math.max(0, this.damageIndicatorTimer / 0.85));
    }

    // Hitmarker decay
    if (this.hitmarkerTimer > 0) {
      this.hitmarkerTimer -= dt;
      if (this.hitmarkerTimer <= 0) {
        this.ui.hitmarker.classList.remove('active', 'headshot');
        this.ui.hsBadge.classList.add('hidden');
      }
    }

    // Damage overlay decay
    if (this.lastDamageOverlay > 0) {
      this.lastDamageOverlay = Math.max(0, this.lastDamageOverlay - dt * 2.2);
      this.ui.damageOverlay.style.opacity = String(this.lastDamageOverlay);
    }

    this._updateEffects(dt);

    // Renderiza mundo 3D e depois a pistola em primeira pessoa por cima (sem clipping!)
    // Atualiza overlay de luneta da Sniper quando em ADS
    const scoped = Boolean(active && this.weapon?.getActiveSpec?.()?.hasScope && this.weapon.adsAmount > 0.72);
    if (this.ui.sniperScopeOverlay) this.ui.sniperScopeOverlay.classList.toggle('hidden', !scoped);
    if (this.ui.crosshair) this.ui.crosshair.style.opacity = scoped ? '0' : '1';
    if (!this.player?.isAiming && this.player?.sniperZoom2) {
      this.player.sniperZoom2 = false;
      if (this.ui.scopeZoomTag) this.ui.scopeZoomTag.textContent = '4× • SCROLL ZOOM';
    }

    // Sombras estáticas assadas uma única vez ao carregar mapa ou mudar configuração gráfica
    this.worldEffects.render(this.scene, this.camera, this.arena, dt, false);
    if (this.weapon && this.state !== 'dead') {
      this.weapon.render(this.renderer);
    }
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new ArenaStrikeGame();
});
