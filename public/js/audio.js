import { AUDIO_CONFIG } from './config.js';

/**
 * Gerenciador de áudio híbrido:
 * - Toca arquivos reais (.wav / .ogg / .mp3) carregados de public/assets/audio/
 * - Cai automaticamente para síntese Web Audio API caso algum arquivo ainda não exista.
 */
export class SoundEngine {
  constructor(initialVolume = 0.7, initialSfxVolume = 1.0) {
    this.ctx = null;
    this.masterGain = null;
    this.volume = initialVolume;
    this.sfxVolume = initialSfxVolume;
    this.noiseBuffer = null;
    this.buffers = new Map();
    this._samplesRequested = false;
  }

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.volume;
      const limiter = this.ctx.createDynamicsCompressor();
      limiter.threshold.value = -6;
      limiter.knee.value = 12;
      limiter.ratio.value = 5;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.14;
      this.masterGain.connect(limiter);
      limiter.connect(this.ctx.destination);
      this._createNoiseBuffer();
      this._createOutdoorReverb();
      this._preloadSamples();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  // Reverb curto de espaço aberto (eco seco natural ao ar livre)
  _createOutdoorReverb() {
    if (!this.ctx) return;
    const rate = this.ctx.sampleRate;
    const length = Math.floor(rate * 0.32);
    const impulse = this.ctx.createBuffer(2, length, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        const seconds = i / rate;
        const tail = seconds < 0.022 ? 0 : Math.exp(-(seconds - 0.022) * 15) * 0.12;
        const first = 0.64 * Math.exp(-Math.pow((seconds - (ch ? 0.060 : 0.043)) / 0.0028, 2));
        const second = 0.27 * Math.exp(-Math.pow((seconds - (ch ? 0.088 : 0.101)) / 0.0035, 2));
        data[i] = (Math.random() * 2 - 1) * (tail + first + second);
      }
    }
    this.reverb = this.ctx.createConvolver();
    this.reverb.buffer = impulse;
    this.reverbGain = this.ctx.createGain();
    this.reverbGain.gain.value = 0.28;
    this.reverb.connect(this.reverbGain);
    this.reverbGain.connect(this.masterGain);
  }

  async _preloadSamples() {
    if (this._samplesRequested || !this.ctx) return;
    this._samplesRequested = true;

    const entries = Object.entries(AUDIO_CONFIG || {});
    await Promise.all(
      entries.map(async ([key, url]) => {
        try {
          const res = await fetch(url);
          if (!res.ok) return;
          const arr = await res.arrayBuffer();
          const decoded = await this.ctx.decodeAudioData(arr);
          this.buffers.set(key, decoded);
          console.info(`[AudioManager] Áudio real carregado: ${key} (${url})`);
        } catch {
          // Fallback silencioso para síntese procedural
        }
      })
    );
  }

  _playBuffer(key, gainLevel = 0.85, playbackRate = 1.0, maxDurationSec = null) {
    if (!this.ctx || !this.masterGain || !this.buffers.has(key)) return false;
    const src = this.ctx.createBufferSource();
    src.buffer = this.buffers.get(key);
    src.playbackRate.value = playbackRate;
    const gain = this.ctx.createGain();
    gain.gain.value = gainLevel;
    src.connect(gain);
    gain.connect(this.masterGain);
    src.start(this.ctx.currentTime);
    if (maxDurationSec) {
      src.stop(this.ctx.currentTime + maxDurationSec);
    }
    return true;
  }

  setVolume(v) {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.015);
    }
  }

  setSfxVolume(v) {
    this.sfxVolume = Math.max(0, Math.min(1, v));
  }

  _createNoiseBuffer() {
    const sampleRate = this.ctx.sampleRate;
    const length = sampleRate * 0.6;
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
  }

  playShot(distanceFactor = 1.0, weaponType = 'pistol') {
    if (!this.ctx || !this.masterGain || this.volume <= 0.001 || this.sfxVolume <= 0.001) return;
    const vol = Math.max(0.06, Math.min(1, distanceFactor)) * this.sfxVolume;
    const pitchJitter = 0.96 + Math.random() * 0.08;
    const now = this.ctx.currentTime;

    const hasSample = this._playBuffer(weaponType + 'Shot', 0.67 * vol, pitchJitter);

    const profiles = {
      pistol:  { bp: 1950, end: 340, dur: 0.14, gain: 0.80, punchF: 175, punchEnd: 38, punchD: 0.095, punchG: 0.62, slide: true },
      rifle:   { bp: 1650, end: 260, dur: 0.17, gain: 0.92, punchF: 210, punchEnd: 42, punchD: 0.11,  punchG: 0.72, slide: true },
      ak:      { bp: 1180, end: 185, dur: 0.21, gain: 0.98, punchF: 145, punchEnd: 32, punchD: 0.14,  punchG: 0.84, slide: true },
      smg:     { bp: 2650, end: 520, dur: 0.09, gain: 0.68, punchF: 255, punchEnd: 65, punchD: 0.06,  punchG: 0.44, slide: false },
      shotgun: { bp: 820,  end: 130, dur: 0.34, gain: 1.0,  punchF: 115, punchEnd: 24, punchD: 0.22,  punchG: 0.96, slide: false },
      sniper:  { bp: 980,  end: 110, dur: 0.44, gain: 1.05, punchF: 135, punchEnd: 22, punchD: 0.28,  punchG: 1.05, slide: true },
    };
    const p = profiles[weaponType] || profiles.pistol;

    // 1) Estalo / explosão principal
    const crack = this.ctx.createBufferSource();
    crack.buffer = this.noiseBuffer;
    crack.playbackRate.value = pitchJitter;
    const crackFilter = this.ctx.createBiquadFilter();
    crackFilter.type = 'bandpass';
    crackFilter.frequency.setValueAtTime(p.bp * pitchJitter, now);
    crackFilter.frequency.exponentialRampToValueAtTime(p.end, now + p.dur);
    crackFilter.Q.value = weaponType === 'shotgun' ? 0.5 : 0.75;

    const crackGain = this.ctx.createGain();
    crackGain.gain.setValueAtTime(p.gain * vol * (hasSample ? 0.32 : 0.84), now);
    crackGain.gain.exponentialRampToValueAtTime(0.001, now + p.dur + 0.02);

    crack.connect(crackFilter);
    crackFilter.connect(crackGain);
    crackGain.connect(this.masterGain);
    if (this.reverb) crackGain.connect(this.reverb);
    crack.start(now, Math.random() * 0.085);
    crack.stop(now + p.dur + 0.03);

    // 2) Punch grave
    const punch = this.ctx.createOscillator();
    punch.type = weaponType === 'shotgun' ? 'sawtooth' : 'triangle';
    punch.frequency.setValueAtTime(p.punchF * pitchJitter, now);
    punch.frequency.exponentialRampToValueAtTime(p.punchEnd, now + p.punchD);

    const punchGain = this.ctx.createGain();
    punchGain.gain.setValueAtTime(p.punchG * vol * (hasSample ? 0.62 : 0.87), now);
    punchGain.gain.exponentialRampToValueAtTime(0.001, now + p.punchD + 0.015);

    punch.connect(punchGain);
    punchGain.connect(this.masterGain);
    punch.start(now);
    punch.stop(now + p.punchD + 0.02);
    this._click(now + 0.006, (weaponType === 'shotgun' ? 1970 : 3050) * pitchJitter, 0.12 * vol, 0.026);

    // 3) Mecânica de ferrolho ou pump da escopeta
    if (weaponType === 'shotgun') {
      this._click(now + 0.28, 360, 0.24 * vol, 0.055);
      this._click(now + 0.37, 520, 0.26 * vol, 0.055);
    } else if (p.slide) {
      const slideNoise = this.ctx.createBufferSource();
      slideNoise.buffer = this.noiseBuffer;
      const slideFilter = this.ctx.createBiquadFilter();
      slideFilter.type = 'highpass';
      slideFilter.frequency.value = 2600 * pitchJitter;
      const slideGain = this.ctx.createGain();
      slideGain.gain.setValueAtTime(0.0001, now);
      slideGain.gain.setValueAtTime(0.22 * vol, now + 0.028);
      slideGain.gain.exponentialRampToValueAtTime(0.001, now + 0.072);
      slideNoise.connect(slideFilter);
      slideFilter.connect(slideGain);
      slideGain.connect(this.masterGain);
      slideNoise.start(now + 0.024);
      slideNoise.stop(now + 0.08);
    }

    // 4) Cápsula caindo (próxima)
    if (vol > 0.65 && weaponType !== 'shotgun') {
      setTimeout(() => {
        if (!this._playBuffer('shellCasing', 0.2 * vol, 0.92 + Math.random() * 0.16) && this.ctx) {
          const t = this.ctx.currentTime;
          this._tone(t, 4200 + Math.random() * 700, 0.03 * vol, 0.028, 'sine');
          this._tone(t + 0.08, 4700 + Math.random() * 500, 0.02 * vol, 0.022, 'sine');
        }
      }, 280 + Math.random() * 120);
    }
  }

  playWeaponSwitch() {
    if (!this.ctx || !this.masterGain || this.volume <= 0.001) return;
    const now = this.ctx.currentTime;
    this._click(now, 640, 0.16, 0.045);
    this._click(now + 0.055, 920, 0.12, 0.04);
  }

  playSlide() {
    if (!this.ctx || !this.masterGain || this.volume <= 0.001) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(680, now);
    f.frequency.exponentialRampToValueAtTime(320, now + 0.42);
    f.Q.value = 0.9;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.01, now);
    g.gain.linearRampToValueAtTime(0.32, now + 0.05);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    src.connect(f);
    f.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.48);
  }

  playGrenadePin() {
    if (!this.ctx || !this.masterGain || this.volume <= 0.001) return;
    const now = this.ctx.currentTime;
    this._tone(now, 1480, 0.16, 0.045, 'triangle', 920);
    this._click(now + 0.055, 2200, 0.12, 0.035);
  }

  playGrenadeBounce() {
    if (!this.ctx || !this.masterGain || this.volume <= 0.001) return;
    const now = this.ctx.currentTime;
    this._tone(now, 520 + Math.random() * 140, 0.16, 0.05, 'triangle', 260);
  }

  playExplosion() {
    if (!this.ctx || !this.masterGain || this.volume <= 0.001) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(950, now);
    lp.frequency.exponentialRampToValueAtTime(95, now + 0.55);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(1.0, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.58);
    src.connect(lp);
    lp.connect(g);
    g.connect(this.masterGain);
    if (this.reverb) g.connect(this.reverb);
    src.start(now);
    src.stop(now + 0.6);
    this._tone(now, 95, 0.92, 0.42, 'sine', 24);
  }

  playFlashbang() {
    if (!this.ctx || !this.masterGain || this.volume <= 0.001) return;
    const now = this.ctx.currentTime;
    this._tone(now, 3200, 0.22, 0.55, 'sine', 2950);
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = 1400;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.75, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    src.connect(f);
    f.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.18);
  }

  playSmokePop() {
    if (!this.ctx || !this.masterGain || this.volume <= 0.001) return;
    const now = this.ctx.currentTime;
    this._tone(now, 240, 0.35, 0.09, 'triangle', 90);
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 1100;
    f.Q.value = 0.6;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.01, now);
    g.gain.linearRampToValueAtTime(0.32, now + 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
    src.connect(f);
    f.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.58);
  }

  // Som metálico ao sacar a faca tática
  playKnifeDraw() {
    if (!this.ctx || !this.masterGain || this.volume <= 0.001) return;
    const now = this.ctx.currentTime;
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2200, now);
    filter.frequency.exponentialRampToValueAtTime(4800, now + 0.14);
    filter.Q.value = 3.0;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    noise.start(now);
    noise.stop(now + 0.17);
  }

  // Som rápido de corte / estocada no ar ou impacto
  playKnifeSwing(hit = false) {
    if (!this.ctx || !this.masterGain || this.volume <= 0.001) return;
    const now = this.ctx.currentTime;
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(hit ? 900 : 1800, now);
    filter.frequency.exponentialRampToValueAtTime(hit ? 220 : 620, now + 0.11);
    filter.Q.value = 1.4;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(hit ? 0.55 : 0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    noise.start(now);
    noise.stop(now + 0.13);
    if (hit) {
      this._tone(now, 145, 0.48, 0.08, 'triangle', 55);
    }
  }

  playDryFire() {
    if (!this.ctx || !this.masterGain || this.volume <= 0.001) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(880, now);
    osc.frequency.exponentialRampToValueAtTime(320, now + 0.03);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.045);
  }

  playReloadStart() {
    if (!this.ctx || !this.masterGain || this.volume <= 0.001) return;
    if (this._playBuffer('reload', 0.72, 1.0)) return;
    const now = this.ctx.currentTime;
    this._click(now, 420, 0.18, 0.06);
    this._click(now + 0.18, 280, 0.15, 0.08);
  }

  playReloadEnd() {
    if (!this.ctx || !this.masterGain || this.volume <= 0.001) return;
    if (this.buffers.has('reload')) return; // o reload.wav real já cobre a sequência inteira
    const now = this.ctx.currentTime;
    this._click(now, 520, 0.22, 0.05);
    this._click(now + 0.12, 760, 0.25, 0.07);
  }

  playHitmarker(isHeadshot = false) {
    if (!this.ctx || !this.masterGain || this.volume <= 0.001) return;
    if (isHeadshot) {
      if (this._playBuffer('headshot', 0.85, 1.0)) return;
      this._playBuffer('hitmarker', 0.75, 1.35);
      const now = this.ctx.currentTime;
      this._tone(now, 1580, 0.28, 0.12, 'sine', 2200);
      return;
    }
    if (this._playBuffer('hitmarker', 0.72, 0.96 + Math.random() * 0.08)) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(980, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.06);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  playKill() {
    if (!this.ctx || !this.masterGain || this.volume <= 0.001) return;
    const now = this.ctx.currentTime;
    this._tone(now, 660, 0.18, 0.12, 'triangle');
    this._tone(now + 0.07, 990, 0.22, 0.22, 'sine');
  }

  playDamage() {
    if (!this.ctx || !this.masterGain || this.volume <= 0.001) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.15);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 380;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.32, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.17);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  playFootstep({ speed = 6, crouching = false, sprinting = false, landing = false } = {}) {
    if (!this.ctx || !this.masterGain || this.volume <= 0.001) return;
    const force = Math.min(1, Math.max(0.25, speed / 9.4));
    const posture = crouching ? 0.42 : sprinting ? 1.16 : 1;
    const intensity = (landing ? 1.15 : 0.42 + force * 0.58) * posture;
    const rate = 0.88 + force * 0.18 + Math.random() * 0.13;
    const hasSample = this._playBuffer('footstepDirt', 0.29 * intensity, rate, 0.24);
    const now = this.ctx.currentTime;
    this._tone(now, 96 + Math.random() * 22, intensity * (hasSample ? 0.05 : 0.13), 0.077, 'sine', 43);
    const grit = this.ctx.createBufferSource();
    grit.buffer = this.noiseBuffer;
    grit.playbackRate.value = rate;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime((crouching ? 810 : 1550) + Math.random() * 460, now);
    filter.frequency.exponentialRampToValueAtTime(490, now + 0.11);
    filter.Q.value = 0.7;
    const envelope = this.ctx.createGain();
    envelope.gain.setValueAtTime(intensity * (hasSample ? 0.07 : 0.19), now);
    envelope.gain.exponentialRampToValueAtTime(0.001, now + 0.125);
    grit.connect(filter);
    filter.connect(envelope);
    envelope.connect(this.masterGain);
    grit.start(now, 0.05 + Math.random() * 0.22);
    grit.stop(now + 0.13);
  }

  playJump() {
    if (!this.ctx || !this.masterGain || this.volume <= 0.001) return;
    const now = this.ctx.currentTime;
    this._tone(now, 180, 0.11, 0.09, 'sine', 300);
  }

  playBombBeep(urgency = 0.0) {
    if (!this.ctx || !this.masterGain || this.volume <= 0.001) return;
    const now = this.ctx.currentTime;
    const freq = 1050 + urgency * 750;
    this._tone(now, freq, 0.22 + urgency * 0.1, 0.085, 'square');
  }

  playBombPlanted() {
    if (!this.ctx || !this.masterGain || this.volume <= 0.001) return;
    const now = this.ctx.currentTime;
    this._tone(now, 520, 0.2, 0.09, 'triangle');
    this._tone(now + 0.11, 780, 0.22, 0.12, 'triangle');
    this._tone(now + 0.24, 1040, 0.25, 0.2, 'sine');
  }

  playBombDefused() {
    if (!this.ctx || !this.masterGain || this.volume <= 0.001) return;
    const now = this.ctx.currentTime;
    this._tone(now, 440, 0.18, 0.12, 'sine');
    this._tone(now + 0.12, 660, 0.2, 0.12, 'sine');
    this._tone(now + 0.24, 880, 0.24, 0.26, 'sine');
  }

  playExplosion() {
    if (!this.ctx || !this.masterGain || this.volume <= 0.001) return;
    const now = this.ctx.currentTime;
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(520, now);
    filter.frequency.exponentialRampToValueAtTime(65, now + 0.55);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.85, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.58);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    noise.start(now);
    noise.stop(now + 0.6);
    this._tone(now, 95, 0.65, 0.45, 'sawtooth', 26);
  }

  playRoundStinger(victory = true) {
    if (!this.ctx || !this.masterGain || this.volume <= 0.001) return;
    const now = this.ctx.currentTime;
    if (victory) {
      this._tone(now, 440, 0.16, 0.15, 'triangle');
      this._tone(now + 0.12, 554, 0.16, 0.15, 'triangle');
      this._tone(now + 0.24, 659, 0.2, 0.34, 'triangle');
    } else {
      this._tone(now, 330, 0.16, 0.2, 'sawtooth');
      this._tone(now + 0.18, 246, 0.18, 0.36, 'sawtooth');
    }
  }

  _click(time, freq, vol, dur) {
    const osc = this.ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(freq, time);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.45, time + dur);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = freq;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(vol, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + dur);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    osc.start(time);
    osc.stop(time + dur + 0.01);
  }

  _tone(time, freq, vol, dur, type = 'sine', endFreq = null) {
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, time);
    if (endFreq) {
      osc.frequency.exponentialRampToValueAtTime(endFreq, time + dur);
    }
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(vol, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + dur);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(time);
    osc.stop(time + dur + 0.01);
  }
}
