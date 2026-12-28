import * as THREE from 'three';
import { GRENADES } from './weaponsData.js';
import { createGrenadeMesh } from './weaponModels.js';

/**
 * Gerenciador de Granadas (HE / Flashbang / Smoke):
 * - Física com gravidade, quique em chão/rampas/paredes
 * - Efeito visual de explosão, flashbang (cegueira direcional) e nuvem de fumaça
 * - Bloqueio de linha de visão dos bots dentro da fumaça
 */
export class GrenadeSystem {
  constructor(scene, arena, sound, callbacks = {}) {
    this.scene = scene;
    this.arena = arena;
    this.sound = sound;
    this.onFragExplode = callbacks.onFragExplode || (() => {});
    this.onFlashExplode = callbacks.onFlashExplode || (() => {});
    this.active = [];
    this.smokeClouds = [];
    this.effects = [];
  }

  throwGrenade(type, origin, dir, ownerId = 'local', team = 'none') {
    const spec = GRENADES[type] || GRENADES.frag;
    const mesh = createGrenadeMesh(type);
    mesh.position.copy(origin);
    this.scene.add(mesh);

    const vel = dir.clone().normalize().multiplyScalar(spec.throwSpeed);
    vel.y += 3.8; // arco natural

    this.active.push({
      type,
      spec,
      mesh,
      pos: origin.clone(),
      vel,
      fuse: spec.fuseSec,
      ownerId,
      team,
      spin: new THREE.Vector3(Math.random() * 10, Math.random() * 10, Math.random() * 10),
    });
    this.sound?.playGrenadePin?.();
  }

  isSmokeBlocking(a, b) {
    if (this.smokeClouds.length === 0) return false;
    const ab = new THREE.Vector3().subVectors(b, a);
    const lenSq = ab.lengthSq();
    if (lenSq < 0.001) return false;
    for (const c of this.smokeClouds) {
      const t = Math.max(0, Math.min(1, new THREE.Vector3().subVectors(c.pos, a).dot(ab) / lenSq));
      const closest = a.clone().addScaledVector(ab, t);
      if (closest.distanceTo(c.pos) < c.radius * 0.85) return true;
    }
    return false;
  }

  update(dt) {
    // 1. Granadas voando / quicando
    for (let i = this.active.length - 1; i >= 0; i--) {
      const g = this.active[i];
      g.fuse -= dt;

      g.vel.y -= 20.5 * dt;
      const prevX = g.pos.x;
      const prevZ = g.pos.z;
      g.pos.x += g.vel.x * dt;
      g.pos.z += g.vel.z * dt;

      // Colisão horizontal contra paredes/coberturas com rebote simples
      const testPos = g.pos.clone();
      this.arena.resolveHorizontalCollision(testPos, 0.16, g.pos.y);
      if (Math.abs(testPos.x - g.pos.x) > 0.002) {
        g.pos.x = prevX;
        g.vel.x *= -0.48;
        this.sound?.playGrenadeBounce?.();
      }
      if (Math.abs(testPos.z - g.pos.z) > 0.002) {
        g.pos.z = prevZ;
        g.vel.z *= -0.48;
        this.sound?.playGrenadeBounce?.();
      }

      g.pos.y += g.vel.y * dt;
      const floorY = this.arena.getFloorHeight(g.pos.x, g.pos.z, g.pos.y) + 0.1;
      if (g.pos.y < floorY) {
        g.pos.y = floorY;
        if (Math.abs(g.vel.y) > 1.2) {
          g.vel.y *= -0.42;
          g.vel.x *= 0.7;
          g.vel.z *= 0.7;
          this.sound?.playGrenadeBounce?.();
        } else {
          g.vel.y = 0;
          g.vel.x *= Math.max(0, 1 - dt * 5.0);
          g.vel.z *= Math.max(0, 1 - dt * 5.0);
        }
      }

      g.mesh.position.copy(g.pos);
      g.mesh.rotation.x += g.spin.x * dt;
      g.mesh.rotation.y += g.spin.y * dt;

      if (g.fuse <= 0) {
        this._detonate(g);
        this.scene.remove(g.mesh);
        this.active.splice(i, 1);
      }
    }

    // 2. Nuvens de fumaça
    for (let i = this.smokeClouds.length - 1; i >= 0; i--) {
      const c = this.smokeClouds[i];
      c.life -= dt;
      c.age += dt;
      const grow = Math.min(1, c.age / 0.85);
      const fade = c.life < 1.8 ? Math.max(0, c.life / 1.8) : 1;
      c.group.scale.setScalar(0.35 + grow * 0.75);
      for (const m of c.mats) {
        m.opacity = 0.86 * fade;
      }
      if (c.life <= 0) {
        this.scene.remove(c.group);
        c.group.traverse((o) => {
          o.geometry?.dispose();
          o.material?.dispose();
        });
        this.smokeClouds.splice(i, 1);
      }
    }

    // 3. Efeitos rápidos de explosão / clarão
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const e = this.effects[i];
      e.life -= dt;
      const k = 1 - Math.max(0, e.life / e.maxLife);
      if (e.kind === 'ring') {
        e.mesh.scale.setScalar(1 + k * e.grow);
        e.mesh.material.opacity = (1 - k) * 0.85;
      } else if (e.kind === 'fire') {
        e.mesh.scale.setScalar(0.6 + k * e.grow);
        e.mesh.material.opacity = (1 - k) * 0.92;
      } else if (e.kind === 'light') {
        e.light.intensity = (1 - k) * e.peak;
      }
      if (e.life <= 0) {
        if (e.mesh) {
          this.scene.remove(e.mesh);
          e.mesh.geometry?.dispose();
          e.mesh.material?.dispose();
        }
        if (e.light) this.scene.remove(e.light);
        this.effects.splice(i, 1);
      }
    }
  }

  _detonate(g) {
    if (g.type === 'frag') {
      this.sound?.playExplosion?.();
      this._spawnExplosionVfx(g.pos);
      this.onFragExplode(g.pos.clone(), g.spec, g.ownerId, g.team);
    } else if (g.type === 'flash') {
      this.sound?.playFlashbang?.();
      this._spawnFlashVfx(g.pos);
      this.onFlashExplode(g.pos.clone(), g.spec, g.ownerId, g.team);
    } else if (g.type === 'smoke') {
      this.sound?.playSmokePop?.();
      this._spawnSmokeCloud(g.pos, g.spec);
    }
  }

  _spawnExplosionVfx(pos) {
    const core = new THREE.Mesh(
      new THREE.SphereGeometry(0.9, 14, 12),
      new THREE.MeshBasicMaterial({ color: 0xffaa33, transparent: true, opacity: 0.95 })
    );
    core.position.copy(pos);
    this.scene.add(core);
    this.effects.push({ kind: 'fire', mesh: core, life: 0.42, maxLife: 0.42, grow: 4.5 });

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.6, 1.0, 28),
      new THREE.MeshBasicMaterial({ color: 0xffe09c, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(pos.x, pos.y + 0.12, pos.z);
    this.scene.add(ring);
    this.effects.push({ kind: 'ring', mesh: ring, life: 0.5, maxLife: 0.5, grow: 6.5 });

    const light = new THREE.PointLight(0xff8c1a, 18, 18);
    light.position.set(pos.x, pos.y + 0.6, pos.z);
    this.scene.add(light);
    this.effects.push({ kind: 'light', light, life: 0.45, maxLife: 0.45, peak: 18 });
  }

  _spawnFlashVfx(pos) {
    const core = new THREE.Mesh(
      new THREE.SphereGeometry(0.55, 12, 10),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1.0 })
    );
    core.position.copy(pos);
    this.scene.add(core);
    this.effects.push({ kind: 'fire', mesh: core, life: 0.25, maxLife: 0.25, grow: 5.0 });

    const light = new THREE.PointLight(0xffffff, 26, 22);
    light.position.set(pos.x, pos.y + 0.5, pos.z);
    this.scene.add(light);
    this.effects.push({ kind: 'light', light, life: 0.35, maxLife: 0.35, peak: 26 });
  }

  _spawnSmokeCloud(pos, spec) {
    const group = new THREE.Group();
    group.position.set(pos.x, pos.y + 1.25, pos.z);
    const mats = [];
    const offsets = [
      [0, 0.2, 0, 2.2],
      [-1.5, -0.1, 0.8, 1.8],
      [1.4, 0.1, -0.7, 1.9],
      [0.4, 1.1, 0.5, 1.65],
      [-0.7, 0.5, -1.3, 1.75],
      [0.9, -0.2, 1.2, 1.7],
    ];
    for (const [x, y, z, r] of offsets) {
      const shade = 0x8b9196 + Math.floor(Math.random() * 0x101010);
      const mat = new THREE.MeshStandardMaterial({
        color: shade,
        roughness: 0.98,
        metalness: 0.0,
        transparent: true,
        opacity: 0.86,
        depthWrite: false,
      });
      const puff = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), mat);
      puff.position.set(x, y, z);
      group.add(puff);
      mats.push(mat);
    }
    this.scene.add(group);
    this.smokeClouds.push({
      group,
      mats,
      pos: group.position.clone(),
      radius: spec.radius,
      life: spec.durationSec,
      age: 0,
    });
  }

  clear() {
    for (const g of this.active) this.scene.remove(g.mesh);
    this.active = [];
    for (const c of this.smokeClouds) this.scene.remove(c.group);
    this.smokeClouds = [];
    for (const e of this.effects) {
      if (e.mesh) this.scene.remove(e.mesh);
      if (e.light) this.scene.remove(e.light);
    }
    this.effects = [];
  }
}
