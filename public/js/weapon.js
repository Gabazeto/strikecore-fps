import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { WEAPONS, DEFAULT_LOADOUT } from './weaponsData.js';
import { buildWeaponModel, applyWeaponSkin, preloadWeapons } from './weaponModels.js';
import { getFabricPBR } from './pbrTextures.js';

function createGlovedHand(side = 1, gloveMat, sleeveMat, knuckleMat, skinMat) {
  const g = new THREE.Group();

  // Antebraço contínuo encaixado diretamente no centro do punho da luva (zero vão!)
  const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.036, 0.30, 6, 12), sleeveMat);
  forearm.rotation.set(Math.PI / 2 - 0.08, 0, side * 0.06);
  forearm.position.set(side * 0.014, -0.02, 0.175);
  g.add(forearm);

  // Punho tático com velcro encostado diretamente na palma
  const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.039, 0.042, 0.056, 12), gloveMat);
  cuff.rotation.x = Math.PI / 2 - 0.08;
  cuff.position.set(side * 0.015, -0.01, 0.044);
  g.add(cuff);

  // Palma da luva
  const palm = new THREE.Mesh(new RoundedBoxGeometry(0.072, 0.062, 0.09, 3, 0.018), gloveMat);
  palm.position.set(side * 0.008, -0.006, -0.006);
  g.add(palm);

  // Protetor rígido dos nós dos dedos
  const plate = new RoundedBoxGeometry(0.015, 0.015, 0.027, 2, 0.006);
  for (let i = 0; i < 4; i++) {
    const knuckle = new THREE.Mesh(plate, knuckleMat);
    knuckle.position.set(side * 0.008 + (i - 1.5) * 0.017, 0.024, -0.026 - (i % 2) * 0.004);
    g.add(knuckle);
  }

  // Dedos curvados envolvendo a arma
  const fingers = new THREE.Mesh(new RoundedBoxGeometry(0.062, 0.048, 0.03, 2, 0.012), gloveMat);
  fingers.position.set(side * 0.004, -0.015, -0.052);
  g.add(fingers);

  // Polegar lateral
  const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.012, 0.04, 4, 8), gloveMat);
  thumb.position.set(-side * 0.026, 0.012, -0.016);
  thumb.rotation.set(1.15, 0, side * 0.35);
  g.add(thumb);

  return g;
}

/**
 * Controlador modular de armas em 1ª pessoa (STRIKECORE):
 * - Primária (M4-T / AK-47 / MPX-9 / M870)
 * - Secundária (G19)
 * - Corpo a corpo (Faca Tática)
 * - Skins dinâmicas + ADS + recuo/spread único + animação de troca e lançamento de granada
 */
export class FirstPersonWeapon {
  constructor(assetLoader, sound) {
    this.assetLoader = assetLoader;
    this.sound = sound;

    this.scene = new THREE.Scene();
    this.baseFov = 64;
    this.camera = new THREE.PerspectiveCamera(this.baseFov, window.innerWidth / window.innerHeight, 0.01, 12);
    this.scene.add(this.camera);

    // Iluminação dedicada para nitidez das armas e luvas
    const hemi = new THREE.HemisphereLight(0xfff1d6, 0x7d6044, 1.55);
    this.scene.add(hemi);
    const key = new THREE.DirectionalLight(0xffe7b8, 2.3);
    key.position.set(2.0, 2.6, 2.4);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x9ec8eb, 1.25);
    rim.position.set(-2.4, 1.4, -1.6);
    this.scene.add(rim);

    // Materiais das luvas e mangas
    const fabric = getFabricPBR();
    this.gloveMat = new THREE.MeshStandardMaterial({ ...fabric, color: 0x756a57, roughness: 0.93 });
    this.sleeveMat = new THREE.MeshStandardMaterial({ ...fabric, color: 0x403c35, roughness: 0.99 });
    this.knuckleMat = new THREE.MeshStandardMaterial({ color: 0x24201c, roughness: 0.72, metalness: 0.2 });
    this.skinMat = new THREE.MeshStandardMaterial({ color: 0xc29372, roughness: 0.85, metalness: 0.02 });

    this.pivot = new THREE.Group();
    this.camera.add(this.pivot);

    this.weaponHolder = new THREE.Group();
    this.pivot.add(this.weaponHolder);

    // Mãos
    this.handR = createGlovedHand(1, this.gloveMat, this.sleeveMat, this.knuckleMat, this.skinMat);
    this.handL = createGlovedHand(-1, this.gloveMat, this.sleeveMat, this.knuckleMat, this.skinMat);
    this.pivot.add(this.handR, this.handL);
    this.supportHandRest = new THREE.Vector3();

    // Cache dos modelos 3D das armas
    this.weaponModels = new Map();
    this.currentModel = null;

    // Loadout e estado
    this.loadout = { ...DEFAULT_LOADOUT };
    this.activeSlot = 'primary'; // 'primary' | 'secondary' | 'knife'
    this.activeWeapon = this.loadout.primary;
    this.ammoState = {};
    this._resetAmmoMap();

    this.isReloading = false;
    this.reloadElapsed = 0;
    this.reloadEndPlayed = false;
    this.lastShotAt = 0;

    this.isSlashing = false;
    this.slashElapsed = 0;
    this.lastKnifeAt = 0;
    this.quickKnifeActive = false;

    this.drawTimer = 0;
    this.grenadeThrowTimer = 0;

    this.isAiming = false;
    this.adsAmount = 0;
    this.recoilAmount = 0;
    this.slideKick = 0;
    this.bloom = 0;
    this.flashTimer = 0;
    this.bobTime = 0;
    this.idleTime = 0;
    this.swayX = 0;
    this.swayY = 0;
    this.strafeTilt = 0;
    this.landDip = 0;
    this.magBaseY = 0;
    this.slideGroup = null;
    this.magazine = null;
    this.muzzleFlashGroup = null;
    this.muzzleFlashLight = null;
  }

  _resetAmmoMap() {
    this.ammoState = {};
    for (const [id, spec] of Object.entries(WEAPONS)) {
      if (spec.category === 'melee') continue;
      this.ammoState[id] = {
        ammo: spec.magSize,
        reserve: spec.reserveAmmo,
      };
    }
  }

  async init() {
    await preloadWeapons(this.assetLoader);
    for (const id of Object.keys(WEAPONS)) {
      const mesh = buildWeaponModel(id, this.loadout.skin, false);
      mesh.visible = false;
      mesh.traverse((c) => {
        if (c.isMesh) c.frustumCulled = false;
      });
      this.weaponHolder.add(mesh);
      this.weaponModels.set(id, mesh);
    }
    this.pivot.traverse((c) => {
      if (c.isMesh) c.frustumCulled = false;
    });
    this._activateWeaponMesh(this.activeWeapon);
  }

  applyLoadout(loadout = {}) {
    this.loadout = { ...this.loadout, ...loadout };
    for (const mesh of this.weaponModels.values()) {
      applyWeaponSkin(mesh, this.loadout.skin);
    }
    if (this.activeSlot === 'primary') {
      this.activeWeapon = this.loadout.primary;
    } else if (this.activeSlot === 'secondary') {
      this.activeWeapon = this.loadout.secondary;
    }
    this._activateWeaponMesh(this.activeWeapon);
  }

  _activateWeaponMesh(weaponId) {
    if (!this.weaponModels.has(weaponId)) weaponId = 'pistol';
    for (const [id, mesh] of this.weaponModels.entries()) {
      mesh.visible = id === weaponId;
    }
    this.currentModel = this.weaponModels.get(weaponId);
    this.slideGroup = this.currentModel.userData.slideGroup || null;
    this.magazine = this.currentModel.userData.magazine || null;
    this.magBaseY = this.magazine ? this.magazine.position.y : 0;
    this.muzzleFlashGroup = this.currentModel.userData.muzzleFlash || null;
    this.muzzleFlashLight = this.currentModel.userData.muzzleLight || null;

    // Ajusta empunhadura das mãos conforme o tipo de arma
    this.currentModel.add(this.handR, this.handL);
    const grip = this.currentModel.userData.gripCenter;
    const support = this.currentModel.userData.supportCenter;
    const usingKnife = weaponId === 'knife';
    this.handR.position.set(grip.x + 0.028, grip.y + 0.008, grip.z + 0.026);
    this.handR.rotation.set(usingKnife ? 0 : 0.22, 0.05, 0.06);
    this.handL.visible = !usingKnife;
    if (support) this.supportHandRest.copy(support);

    if (usingKnife) {
      this.currentModel.rotation.set(0.22, 0.12, -0.35);
    } else if (weaponId === 'pistol') {
      this.handL.rotation.set(0.22, -0.42, -0.2);
    } else if (weaponId === 'smg') {
      this.handL.rotation.set(0.08, -0.22, -0.18);
    } else {
      this.handL.rotation.set(0.08, -0.28, -0.22);
    }

    this.handL.position.copy(this.supportHandRest);
    if (this.muzzleFlashGroup) this.muzzleFlashGroup.visible = false;
    if (this.muzzleFlashLight) this.muzzleFlashLight.intensity = 0;
  }

  getActiveSpec() {
    return WEAPONS[this.activeWeapon] || WEAPONS.pistol;
  }

  get ammo() {
    return this.ammoState[this.activeWeapon]?.ammo ?? 0;
  }
  set ammo(v) {
    if (this.ammoState[this.activeWeapon]) this.ammoState[this.activeWeapon].ammo = v;
  }
  get reserve() {
    return this.ammoState[this.activeWeapon]?.reserve ?? 0;
  }
  set reserve(v) {
    if (this.ammoState[this.activeWeapon]) this.ammoState[this.activeWeapon].reserve = v;
  }

  setTeamColor(team) {
    if (team === 'blue') this.gloveMat.color.setHex(0x2d68a6);
    else if (team === 'red') this.gloveMat.color.setHex(0xb5392f);
    else this.gloveMat.color.setHex(0x786b56);
  }

  equipSlot(slot) {
    let targetWeapon = this.loadout.primary;
    if (slot === 'secondary') targetWeapon = this.loadout.secondary;
    else if (slot === 'knife') targetWeapon = 'knife';
    else slot = 'primary';

    if (this.activeSlot === slot && this.activeWeapon === targetWeapon && !this.quickKnifeActive) return;

    this.activeSlot = slot;
    this.activeWeapon = targetWeapon;
    this.quickKnifeActive = false;
    this.isAiming = false;
    this.isReloading = false;
    this.isSlashing = false;
    this.bloom = 0;
    this.recoilAmount = 0;
    this.drawTimer = 0.2;
    this._activateWeaponMesh(targetWeapon);
    if (targetWeapon === 'knife') this.sound.playKnifeDraw?.();
    else this.sound.playWeaponSwitch?.();
  }

  // Compatibilidade com código legado
  equipWeapon(type) {
    if (type === 'knife') this.equipSlot('knife');
    else if (type === 'pistol') this.equipSlot('secondary');
    else this.equipSlot('primary');
  }

  triggerGrenadeThrowAnim() {
    this.grenadeThrowTimer = 0.34;
    this.isAiming = false;
  }

  triggerKnifeSlash(isQuick = false) {
    const now = performance.now();
    if (this.isSlashing) return false;
    if (now - this.lastKnifeAt < WEAPONS.knife.swingCooldownMs) return false;

    this.lastKnifeAt = now;
    this.isSlashing = true;
    this.slashElapsed = 0;

    if (isQuick && this.activeWeapon !== 'knife') {
      this.quickKnifeActive = true;
      this.isAiming = false;
      this.isReloading = false;
      this._activateWeaponMesh('knife');
    }
    return true;
  }

  resize(width, height) {
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  resetAmmo() {
    this._resetAmmoMap();
    this.isReloading = false;
    this.reloadElapsed = 0;
    this.recoilAmount = 0;
    this.slideKick = 0;
    this.bloom = 0;
    this.flashTimer = 0;
    this.isAiming = false;
    this.adsAmount = 0;
    this.isSlashing = false;
    this.quickKnifeActive = false;
    this.activeSlot = 'primary';
    this.activeWeapon = this.loadout.primary;
    this._activateWeaponMesh(this.activeWeapon);
    this.pivot.rotation.set(0, 0, 0);
  }

  setAiming(aiming) {
    this.isAiming =
      Boolean(aiming) && !this.isReloading && this.activeWeapon !== 'knife' && !this.quickKnifeActive;
  }

  addMouseSway(dx, dy) {
    const mult = 1 - this.adsAmount * 0.72;
    this.swayX = THREE.MathUtils.clamp(this.swayX - dx * 0.00028 * mult, -0.036, 0.036);
    this.swayY = THREE.MathUtils.clamp(this.swayY + dy * 0.00028 * mult, -0.028, 0.028);
  }

  triggerLandingDip(strength = 1.0) {
    this.landDip = Math.min(0.055, this.landDip + 0.035 * strength);
  }

  canShoot() {
    if (this.activeWeapon === 'knife' || this.quickKnifeActive) return false;
    if (this.isReloading || this.drawTimer > 0.06 || this.grenadeThrowTimer > 0.08) return false;
    const spec = this.getActiveSpec();
    return performance.now() - this.lastShotAt >= spec.fireRateMs;
  }

  getCurrentSpread(moveRatio = 0, isSprinting = false, isCrouching = false, isGrounded = true, isSliding = false) {
    const spec = this.getActiveSpec();
    if (!spec.spread) return 0;
    const sp = spec.spread;
    let total = sp.base + this.bloom;
    if (moveRatio > 0.1) total += sp.moveAdd * Math.min(1, moveRatio);
    if (isSprinting && !isSliding) total += sp.sprintAdd;
    if (!isGrounded) total += sp.airAdd;
    if (isSliding) total *= sp.slideMultiplier ?? 0.85;
    else if (isCrouching) total *= sp.crouchMultiplier;
    total *= THREE.MathUtils.lerp(1.0, sp.adsMultiplier, this.adsAmount);
    return total;
  }

  triggerShot() {
    if (!this.canShoot()) return false;
    const spec = this.getActiveSpec();
    const st = this.ammoState[spec.id];
    if (!st || st.ammo <= 0) {
      this.lastShotAt = performance.now();
      if (st && st.reserve > 0) this.startReload();
      else this.sound.playDryFire();
      return false;
    }

    st.ammo -= 1;
    this.lastShotAt = performance.now();

    const sp = spec.spread;
    const adsDamp = THREE.MathUtils.lerp(1.0, 0.52, this.adsAmount);
    this.recoilAmount = Math.min(1.0, this.recoilAmount + (spec.recoil.viewKick || 0.6) * adsDamp);
    this.bloom = Math.min(sp.maxBloom, this.bloom + sp.perShotAdd * (this.isAiming ? 0.62 : 1.0));
    this.slideKick = 1.0;
    this.flashTimer = 0.052;
    if (this.muzzleFlashGroup) {
      this.muzzleFlashGroup.visible = true;
      this.muzzleFlashGroup.rotation.z = Math.random() * Math.PI * 2;
      this.muzzleFlashGroup.scale.setScalar((0.8 + Math.random() * 0.45) * (this.isAiming ? 0.78 : 1.0));
    }
    if (this.muzzleFlashLight) this.muzzleFlashLight.intensity = spec.id === 'shotgun' ? 8.5 : 5.5;

    this.sound.playShot(1.0, spec.soundType || spec.id);
    return true;
  }

  startReload() {
    if (this.activeWeapon === 'knife' || this.quickKnifeActive) return false;
    if (this.isReloading) return false;
    const spec = this.getActiveSpec();
    const st = this.ammoState[spec.id];
    if (!st || st.ammo >= spec.magSize) return false;
    if (st.reserve <= 0) {
      this.sound.playDryFire();
      return false;
    }
    this.isAiming = false;
    this.isReloading = true;
    this.reloadElapsed = 0;
    this.reloadEndPlayed = false;
    this.sound.playReloadStart();
    return true;
  }

  getReloadProgress() {
    if (!this.isReloading) return 0;
    const spec = this.getActiveSpec();
    return Math.min(1, this.reloadElapsed / (spec.reloadDurationMs / 1000));
  }

  update(dt, moveSpeedRatio, isSprinting, isGrounded, strafeInput = 0, isSliding = false, lean = 0) {
    const spec = this.getActiveSpec();
    this.recoilAmount = Math.max(0, this.recoilAmount - dt * 6.5);
    this.slideKick = Math.max(0, this.slideKick - dt * (spec.id === 'shotgun' ? 3.8 : 12.0));
    if (spec.spread) {
      this.bloom = Math.max(0, this.bloom - spec.spread.decayPerSec * dt);
    }
    this.drawTimer = Math.max(0, this.drawTimer - dt);
    this.grenadeThrowTimer = Math.max(0, this.grenadeThrowTimer - dt);
    this.swayX = THREE.MathUtils.lerp(this.swayX, 0, Math.min(1, dt * 11));
    this.swayY = THREE.MathUtils.lerp(this.swayY, 0, Math.min(1, dt * 11));
    this.strafeTilt = THREE.MathUtils.lerp(this.strafeTilt, -strafeInput * 0.045, Math.min(1, dt * 10));
    this.landDip = THREE.MathUtils.lerp(this.landDip, 0, Math.min(1, dt * 12));

    const showingKnife = this.activeWeapon === 'knife' || this.quickKnifeActive;
    const targetAds = this.isAiming && !this.isReloading && !isSprinting && !showingKnife ? 1 : 0;
    this.adsAmount = THREE.MathUtils.lerp(this.adsAmount, targetAds, Math.min(1, dt * 16));

    const adsFovTarget = spec.adsFov || 52;
    const targetWeaponFov = THREE.MathUtils.lerp(this.baseFov, adsFovTarget, this.adsAmount);
    if (Math.abs(this.camera.fov - targetWeaponFov) > 0.05) {
      this.camera.fov = targetWeaponFov;
      this.camera.updateProjectionMatrix();
    }

    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      if (this.flashTimer <= 0) {
        if (this.muzzleFlashGroup) this.muzzleFlashGroup.visible = false;
        if (this.muzzleFlashLight) this.muzzleFlashLight.intensity = 0;
      }
    }

    if (this.slideGroup) {
      this.slideGroup.position.z = this.slideKick * (spec.id === 'shotgun' ? 0.11 : 0.045);
    }

    this.idleTime += dt * 1.9;
    if (isGrounded && moveSpeedRatio > 0.05 && !isSliding) {
      this.bobTime += dt * (isSprinting ? 14 : 9.5);
    }
    const adsDamp = 1 - this.adsAmount * 0.8;
    const bobAmp = (isGrounded && !isSliding ? moveSpeedRatio * (isSprinting ? 0.018 : 0.01) : 0.0025) * adsDamp;
    const bobX = Math.cos(this.bobTime * 0.5) * bobAmp + Math.cos(this.idleTime * 0.7) * 0.0016 * adsDamp;
    const bobY = Math.abs(Math.sin(this.bobTime * 0.5)) * bobAmp * 1.08 + Math.sin(this.idleTime) * 0.002 * adsDamp;

    // Faca slash
    let slashPosX = 0, slashPosY = 0, slashPosZ = 0;
    let slashRotX = 0, slashRotY = 0, slashRotZ = 0;
    if (this.isSlashing) {
      this.slashElapsed += dt;
      const t = Math.min(1, this.slashElapsed / 0.28);
      const swing = Math.sin(t * Math.PI);
      slashPosX = -0.25 * swing;
      slashPosY = 0.08 * swing;
      slashPosZ = -0.18 * swing;
      slashRotX = -0.45 * swing;
      slashRotY = 0.85 * swing;
      slashRotZ = 0.72 * swing;
      if (t >= 1) {
        this.isSlashing = false;
        this.slashElapsed = 0;
        if (this.quickKnifeActive) {
          this.quickKnifeActive = false;
          this._activateWeaponMesh(this.activeWeapon);
        }
      }
    }

    // Recarga
    let reloadRotX = 0, reloadRotZ = 0, reloadPosY = 0, handLDrop = 0;
    if (this.isReloading) {
      this.reloadElapsed += dt;
      const dur = spec.reloadDurationMs / 1000;
      const t = Math.min(1, this.reloadElapsed / dur);
      if (t < 0.22) {
        const k = t / 0.22;
        reloadRotX = -0.34 * k;
        reloadRotZ = 0.52 * k;
        reloadPosY = -0.055 * k;
      } else if (t < 0.72) {
        reloadRotX = -0.34;
        reloadRotZ = 0.52;
        reloadPosY = -0.055;
        const mt = (t - 0.22) / 0.5;
        const drop = mt < 0.5 ? mt * 2 : (1 - mt) * 2;
        handLDrop = drop * 0.14;
        if (this.magazine) this.magazine.position.y = this.magBaseY - handLDrop;
      } else {
        if (!this.reloadEndPlayed) {
          this.reloadEndPlayed = true;
          this.sound.playReloadEnd();
        }
        const k = (t - 0.72) / 0.28;
        reloadRotX = -0.34 * (1 - k);
        reloadRotZ = 0.52 * (1 - k);
        reloadPosY = -0.055 * (1 - k);
        if (this.magazine) this.magazine.position.y = this.magBaseY;
      }
      if (t >= 1) {
        const st = this.ammoState[spec.id];
        if (st) {
          const needed = spec.magSize - st.ammo;
          const taken = Math.min(needed, st.reserve);
          st.ammo += taken;
          st.reserve -= taken;
        }
        this.isReloading = false;
        this.reloadElapsed = 0;
        if (this.magazine) this.magazine.position.y = this.magBaseY;
      }
    }
    this.handL.position.copy(this.supportHandRest);
    this.handL.position.y -= handLDrop;
    if (!showingKnife && spec.id === 'shotgun' && this.slideGroup) {
      this.handL.position.z += this.slideGroup.position.z;
    }

    const drawDrop = (this.drawTimer / 0.2) * -0.18;
    const throwTilt = this.grenadeThrowTimer > 0 ? Math.sin((this.grenadeThrowTimer / 0.34) * Math.PI) * -0.45 : 0;
    const sprintTiltZ = isSprinting && !this.isReloading && !isSliding ? 0.24 : 0;
    const slideTiltZ = isSliding ? -0.22 : 0;
    const sprintPosX = isSprinting && !this.isReloading && !isSliding ? -0.03 : 0;

    if (showingKnife) {
      this.pivot.position.set(
        0.21 + bobX + this.swayX + sprintPosX + slashPosX,
        -0.155 - bobY + this.swayY - this.landDip + slashPosY + drawDrop,
        -0.42 + slashPosZ
      );
      this.pivot.rotation.set(slashRotX + throwTilt, slashRotY + this.swayX * 0.7, slashRotZ + sprintTiltZ + slideTiltZ + this.strafeTilt);
    } else {
      const hp = spec.hipPos || [0.21, -0.155, -0.44];
      const ap = spec.adsPos || [0.0, -0.09, -0.34];
      const bx = THREE.MathUtils.lerp(hp[0], ap[0], this.adsAmount);
      const sightHeight = this.currentModel.userData.sightHeight;
      const by = THREE.MathUtils.lerp(hp[1], sightHeight ? -sightHeight : ap[1], this.adsAmount);
      const bz = THREE.MathUtils.lerp(hp[2], ap[2], this.adsAmount);

      this.pivot.position.set(
        bx + bobX + this.swayX + sprintPosX,
        by - bobY + this.swayY + reloadPosY - this.landDip + drawDrop - this.recoilAmount * 0.009,
        bz + this.recoilAmount * (this.isAiming ? 0.045 : 0.078)
      );
      this.pivot.rotation.set(
        this.recoilAmount * (this.isAiming ? 0.13 : 0.2) + reloadRotX + throwTilt,
        this.swayX * 0.65,
        reloadRotZ + sprintTiltZ + slideTiltZ + this.strafeTilt * adsDamp + this.recoilAmount * 0.025
      );
    }
    this.pivot.position.x += lean * 0.035 * (1 - this.adsAmount);
    this.pivot.rotation.z -= lean * 0.12;
  }

  render(renderer) {
    // Quando a luneta da Sniper está aberta em tela cheia, oculta a arma 3D em 1ª pessoa
    const hideForScope = Boolean(this.getActiveSpec()?.hasScope && this.adsAmount > 0.72);
    if (this.pivot) this.pivot.visible = !hideForScope;
    if (hideForScope) return;
    renderer.clearDepth();
    renderer.render(this.scene, this.camera);
  }
}
