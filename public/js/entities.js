import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { buildWeaponModel, applyWeaponSkin } from './weaponModels.js';
import { applySkinScattering, getFabricPBR } from './pbrTextures.js';

/**
 * Cria arma 3D estilizada para terceira pessoa usando o mesmo catálogo modular da 1ª pessoa.
 */
function createThirdPersonWeapon(weaponId = 'rifle', skinId = 'matte_black') {
  const g = buildWeaponModel(weaponId, skinId, true);
  g.userData.weaponId = weaponId;
  return g;
}

function getTacticalRunClip(run, idle) {
  if (!idle) return run;
  const armTrack = /^(Shoulder|UpperArm|LowerArm|Hand|Index|Middle|Ring|Pinky|Thumb)/;
  const tracks = run.tracks.filter((track) => !armTrack.test(track.name));
  for (const track of idle.tracks) {
    if (armTrack.test(track.name)) tracks.push(track.clone().trim(0, run.duration));
  }
  return new THREE.AnimationClip(run.name, run.duration, tracks, run.blendMode);
}

/**
 * Cria um personagem tático estilizado e arredondado com ambos os braços apontados
 * segurando visivelmente a pistola (com flash, recuo e animação de recarga).
 */
function createProceduralCharacter(colorHex = '#b84a39') {
  const root = new THREE.Group();
  const accentColor = new THREE.Color(colorHex);
  const fabric = getFabricPBR();

  const armorMat = new THREE.MeshStandardMaterial({
    ...fabric,
    color: accentColor,
    roughness: 0.76,
    metalness: 0.1,
  });
  const suitMat = new THREE.MeshStandardMaterial({
    ...fabric,
    color: 0x3b3631,
    roughness: 0.88,
    metalness: 0.06,
  });
  const gearMat = new THREE.MeshStandardMaterial({
    color: 0x2a2622,
    roughness: 0.85,
    metalness: 0.14,
  });
  const visorMat = new THREE.MeshStandardMaterial({
    color: 0x23211e,
    roughness: 0.35,
    metalness: 0.48,
  });
  const gunMat = new THREE.MeshStandardMaterial({
    color: 0x45403a,
    roughness: 0.5,
    metalness: 0.72,
  });

  // Tronco estilizado arredondado + colete tático chanfrado
  const torso = new THREE.Mesh(new RoundedBoxGeometry(0.5, 0.62, 0.3, 3, 0.09), suitMat);
  torso.position.y = 1.1;
  torso.castShadow = true;
  torso.receiveShadow = true;
  root.add(torso);

  const vest = new THREE.Mesh(new RoundedBoxGeometry(0.54, 0.44, 0.34, 3, 0.07), armorMat);
  vest.position.y = 1.14;
  vest.castShadow = true;
  root.add(vest);

  // Cinto tático + bolsos arredondados
  const belt = new THREE.Mesh(new RoundedBoxGeometry(0.51, 0.12, 0.32, 2, 0.04), gearMat);
  belt.position.y = 0.77;
  belt.castShadow = true;
  root.add(belt);

  // Mochila compacta atrás (melhora leitura da silhueta)
  const pack = new THREE.Mesh(new RoundedBoxGeometry(0.32, 0.38, 0.16, 2, 0.05), gearMat);
  pack.position.set(0, 1.16, 0.22);
  pack.castShadow = true;
  root.add(pack);

  // Pescoço
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.095, 0.14, 10), suitMat);
  neck.position.y = 1.45;
  root.add(neck);

  // Cabeça + Capacete tático arredondado
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.185, 14, 12), suitMat);
  head.position.y = 1.66;
  head.scale.set(0.95, 1.04, 1.0);
  head.castShadow = true;
  head.receiveShadow = true;
  head.userData.isHead = true;
  root.add(head);

  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.215, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.58), armorMat);
  helmet.position.y = 1.68;
  helmet.castShadow = true;
  helmet.userData.isHead = true;
  root.add(helmet);

  // Aba frontal discreta do capacete + óculos/visor fosco
  const brim = new THREE.Mesh(new RoundedBoxGeometry(0.28, 0.04, 0.12, 2, 0.015), gearMat);
  brim.position.set(0, 1.72, -0.17);
  brim.userData.isHead = true;
  root.add(brim);

  const visor = new THREE.Mesh(new RoundedBoxGeometry(0.26, 0.09, 0.07, 2, 0.03), visorMat);
  visor.position.set(0, 1.65, -0.16);
  visor.userData.isHead = true;
  root.add(visor);

  // Ombreiras arredondadas
  for (const sx of [-1, 1]) {
    const pad = new THREE.Mesh(new THREE.SphereGeometry(0.125, 10, 8), armorMat);
    pad.position.set(sx * 0.31, 1.32, 0);
    pad.scale.set(1.0, 0.9, 1.0);
    pad.castShadow = true;
    root.add(pad);
  }

  // Pernas articuladas em cápsula + botas
  const makeLeg = (xOff) => {
    const pivot = new THREE.Group();
    pivot.position.set(xOff, 0.72, 0);

    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.096, 0.19, 5, 10), suitMat);
    thigh.position.y = -0.15;
    thigh.castShadow = true;
    pivot.add(thigh);

    const ankleRig = new THREE.Group();
    ankleRig.position.y = -0.33;
    pivot.add(ankleRig);
    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.077, 0.20, 5, 10), suitMat);
    shin.position.y = -0.15;
    shin.castShadow = true;
    ankleRig.add(shin);

    const knee = new THREE.Mesh(new RoundedBoxGeometry(0.13, 0.11, 0.08, 2, 0.03), gearMat);
    knee.position.set(0, 0, -0.08);
    ankleRig.add(knee);

    const boot = new THREE.Mesh(new RoundedBoxGeometry(0.15, 0.14, 0.26, 2, 0.04), gearMat);
    boot.position.set(0, -0.32, -0.04);
    boot.castShadow = true;
    ankleRig.add(boot);
    pivot.userData.knee = ankleRig;

    return pivot;
  };
  const leftLeg = makeLeg(-0.14);
  const rightLeg = makeLeg(0.14);
  root.add(leftLeg, rightLeg);

  // Pivô conjunto dos braços apontando a pistola para a frente (com recuo + recarga!)
  const aimRig = new THREE.Group();
  aimRig.position.set(0, 1.32, -0.05);

  // Braço direito estendido segurando o cabo
  const rightArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.078, 0.42, 6, 10), suitMat);
  rightArm.rotation.x = Math.PI / 2;
  rightArm.position.set(0.28, -0.02, -0.24);
  rightArm.castShadow = true;
  aimRig.add(rightArm);

  // Luva direita
  const gloveR = new THREE.Mesh(new RoundedBoxGeometry(0.11, 0.1, 0.12, 2, 0.03), armorMat);
  gloveR.position.set(0.26, -0.02, -0.46);
  aimRig.add(gloveR);

  // Braço esquerdo apoiando a pistola em postura tática
  const leftArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.076, 0.46, 6, 10), suitMat);
  leftArm.rotation.set(Math.PI / 2, 0, -0.48);
  leftArm.position.set(-0.08, -0.04, -0.26);
  leftArm.castShadow = true;
  aimRig.add(leftArm);

  // Luva esquerda
  const gloveL = new THREE.Mesh(new RoundedBoxGeometry(0.1, 0.09, 0.11, 2, 0.03), armorMat);
  gloveL.position.set(0.18, -0.04, -0.47);
  aimRig.add(gloveL);

  // Arma 3D visível na mão direita (trocável dinamicamente por setEquippedWeapon)
  const weaponMount = new THREE.Group();
  weaponMount.position.copy(gloveR.position);
  aimRig.add(weaponMount);

  root.add(aimRig);

  root.userData.leftLeg = leftLeg;
  root.userData.rightLeg = rightLeg;
  root.userData.aimRig = aimRig;
  root.userData.supportArm = leftArm;
  root.userData.supportHand = gloveL;
  root.userData.weaponMount = weaponMount;
  root.userData.armorMat = armorMat;
  root.userData.baseColor = accentColor.clone();

  return root;
}

/**
 * Cria um Sprite flutuante com nickname e barra de vida.
 */
function createNameTagSprite(name, colorHex = '#b84a39') {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 68;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;

  const mat = new THREE.SpriteMaterial({
    map: tex,
    depthTest: true,
    transparent: true,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(1.7, 0.45, 1);
  sprite.position.set(0, 2.24, 0);

  const update = (newName, hpRatio) => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = 'rgba(28, 23, 18, 0.8)';
    ctx.beginPath();
    ctx.roundRect(14, 8, canvas.width - 28, 52, 12);
    ctx.fill();

    ctx.font = 'bold 22px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f7efe2';
    ctx.fillText(String(newName).slice(0, 14), canvas.width / 2, 34);

    const bx = 34;
    const by = 44;
    const bw = canvas.width - 68;
    const bh = 8;
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(bx, by, bw, bh);

    const ratio = Math.max(0, Math.min(1, hpRatio));
    ctx.fillStyle = ratio > 0.5 ? '#629653' : ratio > 0.25 ? '#d1943e' : colorHex;
    ctx.fillRect(bx, by, bw * ratio, bh);

    tex.needsUpdate = true;
  };

  update(name, 1);
  sprite.userData.updateTag = update;
  return sprite;
}

/**
 * Representação 3D reutilizável para Bots (modo solo) e Jogadores Remotos (multiplayer).
 */
export class CharacterEntity {
  constructor(id, name, color = '#b84a39', assetLoader, options = {}) {
    this.id = id;
    this.name = name;
    this.color = color;
    this.assetLoader = assetLoader;
    // Apenas ALIADOS exibem marcador/nome acima da cabeça (inimigos ficam sem tag!)
    this.isAlly = Boolean(options.isAlly);
    this.team = options.team || 'none';

    this.root = new THREE.Group();
    this.model = null;
    this.mixer = null;
    this.actions = {};
    this.activeActionName = null;
    this.oneShotActionName = null;
    this.oneShotTimer = 0;
    this.isExternal = false;
    this.teamRing = null;
    this.bodyHitbox = null;
    this.headHitbox = null;
    this.legHitbox = null;
    this.footBones = null;
    this.solePoint = new THREE.Vector3();
    this.hitFlashMats = [];
    this.weaponMount = null;
    this.equippedWeaponId = options.weapon || 'rifle';
    this.equippedSkinId = options.skin || 'matte_black';
    this.isSliding = false;
    this.slideAmount = 0;
    this.nameTag = createNameTagSprite(name, color);
    this.nameTag.visible = this.isAlly;
    this.root.add(this.nameTag);

    this.hitboxMeshes = [];
    this.hp = 100;
    this.maxHp = 100;
    this.alive = true;
    this.kills = 0;
    this.deaths = 0;

    this.targetPos = new THREE.Vector3();
    this.targetYaw = 0;
    this.prevInterpPos = new THREE.Vector3();
    this.motionSpeed = 0;
    this.walkCycle = Math.random() * Math.PI * 2;
    this.hitFlashTimer = 0;
    this.flashTimer = 0;
    this.recoilKick = 0;
    this.reloadTimer = 0;
    this.isMoving = false;
    this.isCrouching = false;
    this.crouchAmount = 0;
  }

  async init(scene) {
    const { object, animations, isExternal } = await this.assetLoader.loadModel('player', () =>
      createProceduralCharacter(this.color)
    );
    this.model = object;
    this.isExternal = isExternal;
    this.root.add(object);

    // Tinge apenas o uniforme/equipamento tático com a cor do time (Azul ou Vermelho),
    // preservando visor, pele, botas, luvas e metal com acabamento realista fosco.
    if (isExternal) {
      const tintColor = new THREE.Color(this.color);
      const tintedSet = new Set();
      let hasNamedSwatMats = false;
      object.traverse((child) => {
        if (!child.isMesh || !child.material) return;
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        for (const m of mats) {
          if (m.name === 'Swat' || m.name === 'Swat_Black' || m.name === 'Swat_Gear') {
            hasNamedSwatMats = true;
          }
        }
      });

      object.traverse((child) => {
        if (child.isMesh && child.material) {
          const mats = Array.isArray(child.material) ? child.material : [child.material];
          for (const m of mats) {
            if (!m.color || tintedSet.has(m)) continue;
            if (hasNamedSwatMats) {
              const fab = getFabricPBR();
              if (m.name === 'Skin' && m.isMeshStandardMaterial) applySkinScattering(m);
              if (m.name === 'Swat') {
                m.color.copy(tintColor).lerp(new THREE.Color(0x595b56), 0.18);
                m.roughnessMap = fab.roughnessMap;
                m.normalMap = fab.normalMap;
                m.aoMap = fab.aoMap;
                m.aoMapIntensity = 0.48;
                m.roughness = 0.9;
                m.metalness = 0.04;
                m.needsUpdate = true;
                this.hitFlashMats.push(m);
              } else if (m.name === 'Swat_Gear') {
                m.color.setHex(0x3e3a32).lerp(tintColor, 0.26);
                m.roughnessMap = fab.roughnessMap;
                m.normalMap = fab.normalMap;
                m.aoMap = fab.aoMap;
                m.aoMapIntensity = 0.52;
                m.roughness = 0.9;
                m.needsUpdate = true;
                this.hitFlashMats.push(m);
              } else if (m.name === 'Swat_Black') {
                m.color.setHex(0x363330);
                m.roughnessMap = fab.roughnessMap;
                m.normalMap = fab.normalMap;
                m.aoMap = fab.aoMap;
                m.aoMapIntensity = 0.42;
                m.roughness = 0.82;
                m.metalness = 0.12;
                m.needsUpdate = true;
                this.hitFlashMats.push(m);
              }
            } else {
              // Fallback genérico para modelos externos sem materiais SWAT (ex.: Soldier.glb)
              m.color.lerp(tintColor, 0.58);
              this.hitFlashMats.push(m);
            }
            tintedSet.add(m);
          }
        }
      });

      const chest = object.getObjectByName('Chest');
      if (chest && object.getObjectByName('Swat_Head')) {
        const patch = new THREE.Mesh(
          new RoundedBoxGeometry(0.10, 0.056, 0.020, 1, 0.007),
          new THREE.MeshStandardMaterial({ ...getFabricPBR(), color: tintColor, roughness: 0.94 })
        );
        patch.position.set(0.105, -0.024, 0.133);
        chest.add(patch);
      }

      // Anel discreto no chão SOMENTE para aliados (inimigos não têm marcador!)
      if (this.isAlly) {
        this.teamRing = new THREE.Mesh(
          new THREE.RingGeometry(0.42, 0.54, 24),
          new THREE.MeshBasicMaterial({ color: this.color, side: THREE.DoubleSide, transparent: true, opacity: 0.72 })
        );
        this.teamRing.rotation.x = -Math.PI / 2;
        this.teamRing.position.y = 0.04;
        this.root.add(this.teamRing);
      }

      // Anexa o suporte modular de arma 3D diretamente ao osso da mão direita
      const handBone =
        object.getObjectByName('Hand.R') ||
        object.getObjectByName('HandR') ||
        object.getObjectByName('Hand_R') ||
        object.getObjectByName('mixamorig:RightHand') ||
        object.getObjectByName('RightHand') ||
        object.getObjectByName('hand_r');
      if (handBone) {
        const mount = new THREE.Group();
        const boneScale = new THREE.Vector3();
        handBone.getWorldScale(boneScale);
        const inv = boneScale.x > 0.0001 ? 1 / boneScale.x : 1;
        mount.scale.setScalar(inv * 0.96);
        if (handBone.name === 'Hand.R' || handBone.name === 'HandR' || handBone.name === 'Hand_R') {
          mount.quaternion.set(0.449, -0.5548, 0.4473, 0.539).normalize();
          mount.position.set(0.028 * inv, 0.082 * inv, 0.018 * inv);
        }
        handBone.add(mount);
        this.weaponMount = mount;
        this.setEquippedWeapon(this.equippedWeaponId, this.equippedSkinId);
      }

      // Configura AnimationMixer para todas as animações esqueléticas do GLB
      if (animations && animations.length > 0) {
        this.mixer = new THREE.AnimationMixer(object);
        const oneShotNames = new Set(['Shoot', 'Reload', 'HitChest', 'HitHead', 'Death', 'JumpStart', 'JumpLand']);
        const idle = animations.find((clip) => clip.name === 'Idle');
        for (const clip of animations) {
          const action = this.mixer.clipAction(clip.name === 'Run' ? getTacticalRunClip(clip, idle) : clip);
          if (oneShotNames.has(clip.name)) {
            action.setLoop(THREE.LoopOnce, 1);
            action.clampWhenFinished = clip.name === 'Death';
          }
          this.actions[clip.name] = action;
        }
        if (this.actions.Idle) {
          this.actions.Idle.play();
          this.activeActionName = 'Idle';
        } else if (animations[0]) {
          this.actions[animations[0].name].play();
          this.activeActionName = animations[0].name;
        }
      }

      // Hitboxes em 3 zonas: cabeça / tronco / pernas (acompanham agachar e slide!)
      this._createExternalHitboxes(object);
    } else if (object.userData?.weaponMount) {
      this.weaponMount = object.userData.weaponMount;
      this.setEquippedWeapon(this.equippedWeaponId, this.equippedSkinId);
    }

    object.traverse((child) => {
      if (child.isMesh) {
        if (child.userData.zone) return;
        child.castShadow = true;
        child.receiveShadow = true;
        if (!isExternal && !this.weaponMount?.getObjectById(child.id)) {
          child.userData.entityId = this.id;
          if (child.userData.isHead === undefined) {
            child.userData.isHead = child.name.toLowerCase().includes('head');
          }
          this.hitboxMeshes.push(child);
        }
      }
    });

    scene.add(this.root);
    return this;
  }

  _createExternalHitboxes(model) {
    const addHitbox = (parent, geometry, position, zone) => {
      const mesh = new THREE.Mesh(
        geometry,
        new THREE.MeshBasicMaterial({ visible: false })
      );
      mesh.position.set(...position);
      mesh.userData = { entityId: this.id, isHead: zone === 'head', zone };
      parent.add(mesh);
      this.hitboxMeshes.push(mesh);
      return mesh;
    };

    const head = model.getObjectByName('Head');
    const chest = model.getObjectByName('Chest');
    const hips = model.getObjectByName('Hips');
    const findLegBone = (name, side) =>
      model.getObjectByName(`${name}${side}`) || model.getObjectByName(`${name}.${side}`);
    const legs = ['L', 'R'].map((side) => ({
      thigh: findLegBone('UpperLeg', side),
      shin: findLegBone('LowerLeg', side),
      foot: findLegBone('Foot', side),
    }));

    if (!head || !chest || !hips || !legs.every(({ thigh, shin, foot }) => thigh && shin && foot)) {
      this.legHitbox = addHitbox(this.root, new THREE.CapsuleGeometry(0.28, 0.42, 6, 8), [0, 0.38, 0], 'legs');
      this.bodyHitbox = addHitbox(this.root, new THREE.CapsuleGeometry(0.32, 0.46, 6, 8), [0, 1.06, 0], 'body');
      this.headHitbox = addHitbox(this.root, new THREE.SphereGeometry(0.24, 10, 8), [0, 1.62, 0], 'head');
      return;
    }

    const headShape = new THREE.SphereGeometry(1, 12, 8);
    headShape.scale(0.13, 0.18, 0.14);
    addHitbox(head, headShape, [0, 0.08, 0.01], 'head');
    addHitbox(chest, new THREE.BoxGeometry(0.35, 0.31, 0.25), [0, -0.05, 0.015], 'body');
    addHitbox(hips, new THREE.BoxGeometry(0.30, 0.27, 0.22), [0, 0.11, 0.005], 'body');

    for (const { thigh, shin } of legs) {
      addHitbox(thigh, new THREE.CapsuleGeometry(0.09, 0.28, 4, 8), [0, 0.21, 0], 'legs');
      addHitbox(shin, new THREE.CapsuleGeometry(0.08, 0.36, 4, 8), [0, 0.25, 0], 'legs');
    }
    this.footBones = legs.map(({ foot }) => foot);
  }

  _switchAnimation(name, fadeSec = 0.16) {
    if (!this.mixer || !this.actions[name] || this.activeActionName === name) return;
    const prev = this.activeActionName ? this.actions[this.activeActionName] : null;
    const next = this.actions[name];
    next.enabled = true;
    next.timeScale = 1.0;
    next.reset().setEffectiveWeight(1).fadeIn(fadeSec).play();
    if (prev) prev.fadeOut(fadeSec);
    this.activeActionName = name;
  }

  _playOneShot(name, durationSec = null, fadeSec = 0.08) {
    if (!this.mixer || !this.actions[name]) return false;
    const action = this.actions[name];
    const clipDur = action.getClip()?.duration || 0.4;
    const speed = durationSec && durationSec > 0.05 ? clipDur / durationSec : 1.0;

    if (this.oneShotActionName && this.oneShotActionName !== name && this.actions[this.oneShotActionName]) {
      this.actions[this.oneShotActionName].fadeOut(fadeSec);
    } else if (this.activeActionName && this.activeActionName !== name && this.actions[this.activeActionName]) {
      this.actions[this.activeActionName].fadeOut(fadeSec);
    }

    action.reset();
    action.enabled = true;
    action.setEffectiveWeight(1);
    action.timeScale = speed;
    action.fadeIn(fadeSec).play();

    this.oneShotActionName = name;
    this.oneShotTimer = (durationSec || clipDur) - fadeSec * 0.5;
    return true;
  }

  setState(x, y, z, yaw, moving = false) {
    this.motionSpeed = 0;
    this.root.position.set(x, y, z);
    this.root.rotation.y = yaw;
    this.targetPos.set(x, y, z);
    this.targetYaw = yaw;
    this.isMoving = moving;
  }

  setNetworkTarget(x, y, z, yaw, moving = false) {
    this.targetPos.set(x, y, z);
    this.targetYaw = yaw;
    this.isMoving = moving;
  }

  setHp(hp) {
    this.hp = Math.max(0, Math.min(this.maxHp, hp));
    this.nameTag.userData.updateTag(this.name, this.hp / this.maxHp);
  }

  setMotionSpeed(speed) {
    this.motionSpeed = Math.max(0, speed);
  }

  setCrouching(crouching) {
    this.isCrouching = Boolean(crouching);
  }

  setSliding(sliding) {
    this.isSliding = Boolean(sliding);
  }

  setEquippedWeapon(weaponId = 'rifle', skinId = this.equippedSkinId) {
    const safeWeapon = weaponId || 'pistol';
    const safeSkin = skinId || 'matte_black';
    const sameWeapon =
      this.equippedWeaponId === safeWeapon &&
      this.model?.userData?.activeWeaponMesh?.userData?.weaponId === safeWeapon;

    this.equippedWeaponId = safeWeapon;
    this.equippedSkinId = safeSkin;

    if (!this.weaponMount) return;
    if (sameWeapon) {
      applyWeaponSkin(this.model.userData.activeWeaponMesh, safeSkin);
      return;
    }

    while (this.weaponMount.children.length > 0) {
      const old = this.weaponMount.children.pop();
      old.traverse((o) => {
        o.geometry?.dispose();
        if (o.material) {
          if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
          else o.material.dispose();
        }
      });
    }

    const wMesh = createThirdPersonWeapon(safeWeapon, safeSkin);
    if (safeWeapon === 'pistol') {
      wMesh.scale.setScalar(0.95);
    } else if (safeWeapon === 'smg') {
      wMesh.scale.setScalar(1.05);
    } else if (safeWeapon !== 'knife') {
      wMesh.scale.setScalar(1.12);
    }
    wMesh.position.copy(wMesh.userData.gripCenter).multiplyScalar(-wMesh.scale.x);
    this.weaponMount.add(wMesh);
    if (this.model) {
      this.model.userData.activeWeaponMesh = wMesh;
      this.model.userData.muzzleFlash = wMesh.userData.muzzleFlash || null;
      this.model.userData.muzzleLight = wMesh.userData.muzzleLight || null;
      const { supportArm, supportHand } = this.model.userData;
      if (supportArm && supportHand) {
        const rest = wMesh.userData.supportCenter;
        supportHand.visible = Boolean(rest);
        const shoulder = new THREE.Vector3(-0.25, 0.015, 0);
        const target = rest
          ? supportHand.position.copy(rest).multiplyScalar(wMesh.scale.x).add(wMesh.position).add(this.weaponMount.position)
          : supportHand.position.set(-0.28, -0.23, -0.10);
        supportArm.position.copy(shoulder).lerp(target, 0.5);
        const span = target.clone().sub(shoulder);
        supportArm.scale.y = span.length() / 0.56;
        supportArm.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), span.normalize());
      }
    }
  }

  setAlive(alive) {
    const wasAlive = this.alive;
    this.alive = alive;
    if (alive) {
      this.root.visible = true;
      this.nameTag.visible = this.isAlly;
      if (this.teamRing) this.teamRing.visible = true;
      this.setHp(this.maxHp);
      this.oneShotActionName = null;
      this.oneShotTimer = 0;
      if (this.mixer) {
        if (this.actions.Death) this.actions.Death.stop();
        if (this.actions.Idle) {
          this.activeActionName = null;
          this._switchAnimation('Idle', 0.05);
        }
      }
    } else {
      this.nameTag.visible = false;
      if (this.teamRing) this.teamRing.visible = false;
      const ud = this.model?.userData;
      if (ud?.muzzleFlash) ud.muzzleFlash.visible = false;
      if (ud?.muzzleLight) ud.muzzleLight.intensity = 0;
      if (this.mixer && this.actions.Death) {
        // Mantém o corpo visível tocando a animação de morte até o respawn!
        if (wasAlive) {
          this.root.visible = true;
          this.oneShotActionName = null;
          this.oneShotTimer = 0;
          const prev = this.activeActionName ? this.actions[this.activeActionName] : null;
          if (prev) prev.fadeOut(0.08);
          this.actions.Death.reset().setEffectiveWeight(1).fadeIn(0.08).play();
          this.activeActionName = 'Death';
        }
      } else {
        this.root.visible = false;
      }
    }
  }

  triggerHitFlash(isHead = false) {
    this.hitFlashTimer = 0.14;
    const armorMat = this.model?.userData?.armorMat;
    if (armorMat) {
      armorMat.emissive.setHex(0xfff2d6);
      armorMat.emissiveIntensity = 0.85;
    }
    for (const m of this.hitFlashMats) {
      if (m.emissive) {
        m.emissive.setHex(0xfff0cc);
        m.emissiveIntensity = 0.45;
      }
    }
    if (this.alive && this.oneShotActionName !== 'Reload') {
      const clip = isHead && this.actions.HitHead ? 'HitHead' : 'HitChest';
      if (this.actions[clip]) this._playOneShot(clip, 0.24, 0.05);
    }
  }

  triggerMuzzleFlash() {
    this.flashTimer = 0.095;
    this.recoilKick = 1.0; // recuo visível no braço/pistola!
    const mf = this.model?.userData?.muzzleFlash;
    const ml = this.model?.userData?.muzzleLight;
    if (mf) {
      mf.visible = true;
      mf.rotation.z = Math.random() * Math.PI * 2;
      mf.scale.setScalar(0.85 + Math.random() * 0.4);
    }
    if (ml) ml.intensity = 7;
    if (this.alive && this.actions.Shoot && this.oneShotActionName !== 'Reload') {
      this._playOneShot('Shoot', 0.22, 0.04);
    }
  }

  triggerReload(durationSec = 1.1) {
    this.reloadTimer = durationSec;
    if (this.alive && this.actions.Reload) {
      this._playOneShot('Reload', durationSec, 0.1);
    }
  }

  getMuzzleWorldPosition() {
    const mf = this.model?.userData?.muzzleFlash;
    if (mf) {
      const p = new THREE.Vector3();
      mf.getWorldPosition(p);
      return p;
    }
    return this.root.position.clone().add(new THREE.Vector3(0, 1.32, 0));
  }

  update(dt, interpolate = false, followRate = 13) {
    if (!this.alive) {
      // Continua atualizando apenas o mixer para completar a animação de morte
      if (this.mixer && this.actions.Death && this.root.visible) {
        this.mixer.timeScale = 1.0;
        this.mixer.update(dt);
      }
      return;
    }

    if (interpolate) {
      this.prevInterpPos.copy(this.root.position);
      const blend = 1 - Math.exp(-followRate * dt);
      this.root.position.lerp(this.targetPos, blend);
      const distance = Math.hypot(
        this.root.position.x - this.prevInterpPos.x,
        this.root.position.z - this.prevInterpPos.z
      );
      const speed = dt > 0 ? distance / dt : 0;
      // Filtra as oscilações entre pacotes sem prolongar passos na parada.
      this.motionSpeed = speed < 0.12 ? 0 :
        THREE.MathUtils.lerp(this.motionSpeed, speed, 1 - Math.exp(-18 * dt));
      this.isMoving = this.motionSpeed > 0.12 && !this.isSliding;
      let diff = this.targetYaw - this.root.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.root.rotation.y += diff * blend;
    }

    // Animação esquelética completa (Idle, Walk, Jog, Run, CrouchIdle, CrouchWalk + one-shots)
    if (this.mixer) {
      const spd = this.motionSpeed;
      let desiredAnim = 'Idle';
      let timeScale = 1.0;

      if ((this.isCrouching || this.isSliding) && this.actions.CrouchIdle) {
        if (this.isMoving && this.actions.CrouchWalk) {
          desiredAnim = 'CrouchWalk';
          timeScale = Math.min(spd / 3.2, 1.4);
        } else {
          desiredAnim = 'CrouchIdle';
        }
      } else if (spd > 6.6 && this.actions.Run && !this.isCrouching) {
        desiredAnim = 'Run';
        timeScale = Math.min(spd / 8.2, 1.35);
      } else if (spd > 4.2 && this.actions.Jog) {
        desiredAnim = 'Jog';
        timeScale = Math.min(spd / 5.4, 1.35);
      } else if (this.isMoving && this.actions.Walk) {
        desiredAnim = 'Walk';
        timeScale = Math.min(spd / 3.2, 1.45);
      }

      if (this.oneShotActionName) {
        this.oneShotTimer -= dt;
        if (this.oneShotTimer <= 0) {
          const prevOneShot = this.actions[this.oneShotActionName];
          if (prevOneShot) prevOneShot.fadeOut(0.12);
          this.oneShotActionName = null;
          this.activeActionName = null;
          this._switchAnimation(desiredAnim, 0.12);
        }
      } else {
        this._switchAnimation(desiredAnim, 0.16);
        if (this.actions[this.activeActionName]) {
          this.actions[this.activeActionName].timeScale = timeScale;
        }
      }

      this.mixer.timeScale = 1.0;
      this.mixer.update(dt);
    }

    // Animação suave de agachar e deslizar (usa pose real dos ossos quando CrouchIdle existe)
    this.crouchAmount = THREE.MathUtils.lerp(
      this.crouchAmount,
      this.isCrouching || this.isSliding ? 1 : 0,
      Math.min(1, dt * 13)
    );
    this.slideAmount = THREE.MathUtils.lerp(
      this.slideAmount,
      this.isSliding ? 1 : 0,
      Math.min(1, dt * 14)
    );
    const hasBoneCrouch = Boolean(this.mixer && this.actions.CrouchIdle);
    if (this.model) {
      const baseScaleY = this.model.userData.baseScaleY ?? this.model.scale.y;
      this.model.userData.baseScaleY = baseScaleY;
      const postureScale = hasBoneCrouch
        ? 1 - (this.footBones ? this.slideAmount * 0.27 : 0)
        : 1 - this.crouchAmount * 0.24 - this.slideAmount * 0.14;
      this.model.scale.y = baseScaleY * postureScale;
      // Inclina levemente para trás durante o slide em 3ª pessoa
      this.model.rotation.x = this.slideAmount * -0.42;
      this.model.position.y = -this.slideAmount * 0.12;
      if (this.footBones) {
        this.root.updateWorldMatrix(true, true);
        let lowestSoleY = Infinity;
        for (const foot of this.footBones) {
          for (const forward of [-0.06, 0.21]) {
            this.solePoint.set(0, forward, 0.024).applyMatrix4(foot.matrixWorld);
            lowestSoleY = Math.min(lowestSoleY, this.solePoint.y);
          }
        }
        this.model.position.y += this.root.matrixWorld.elements[13] - lowestSoleY;
        this.model.updateMatrixWorld(true);
      }
    }
    const dropH = this.crouchAmount * 0.42 + this.slideAmount * 0.22;
    if (this.headHitbox) {
      this.headHitbox.position.y = 1.62 - dropH;
    }
    if (this.bodyHitbox) {
      this.bodyHitbox.position.y = 1.06 - dropH * 0.56;
      this.bodyHitbox.scale.y = Math.max(0.55, 1 - this.crouchAmount * 0.22 - this.slideAmount * 0.14);
    }
    if (this.legHitbox) {
      this.legHitbox.scale.y = Math.max(0.5, 1 - this.crouchAmount * 0.25);
      this.legHitbox.position.y = 0.38 - this.crouchAmount * 0.08;
    }
    this.nameTag.position.y = 2.24 - dropH;

    const ud = this.model?.userData;
    if (ud?.leftLeg && ud?.rightLeg) {
      if (this.isMoving) {
        const speed = this.motionSpeed;
        const stride = THREE.MathUtils.clamp(speed / 7.2, 0.32, 1.15);
        this.walkCycle += dt * speed * 1.65;
        const swing = Math.sin(this.walkCycle) * 0.49 * stride * (1 - this.crouchAmount * 0.38);
        ud.leftLeg.rotation.x = swing;
        ud.rightLeg.rotation.x = -swing;
        ud.leftLeg.userData.knee.rotation.x = Math.max(0, -swing * 1.25);
        ud.rightLeg.userData.knee.rotation.x = Math.max(0, swing * 1.25);
      } else {
        ud.leftLeg.rotation.x = THREE.MathUtils.lerp(ud.leftLeg.rotation.x, 0, Math.min(1, dt * 10));
        ud.rightLeg.rotation.x = THREE.MathUtils.lerp(ud.rightLeg.rotation.x, 0, Math.min(1, dt * 10));
        ud.leftLeg.userData.knee.rotation.x *= Math.max(0, 1 - dt * 10);
        ud.rightLeg.userData.knee.rotation.x *= Math.max(0, 1 - dt * 10);
      }
    }

    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer -= dt;
      if (this.hitFlashTimer <= 0) {
        if (ud?.armorMat) {
          ud.armorMat.emissive.setHex(0x000000);
          ud.armorMat.emissiveIntensity = 0;
        }
        for (const m of this.hitFlashMats) {
          if (m.emissive) {
            m.emissive.setHex(0x000000);
            m.emissiveIntensity = 0;
          }
        }
      }
    }

    // Decaimento do clarão, recuo e animação de recarga do braço/pistola
    this.recoilKick = Math.max(0, this.recoilKick - dt * 9.5);
    if (this.reloadTimer > 0) this.reloadTimer = Math.max(0, this.reloadTimer - dt);

    const aimRig = ud?.aimRig;
    if (aimRig) {
      const reloadTilt = this.reloadTimer > 0 ? Math.sin(Math.min(1, this.reloadTimer) * Math.PI) * 0.65 : 0;
      aimRig.rotation.x = this.recoilKick * 0.28 - reloadTilt;
      aimRig.position.z = -0.05 + this.recoilKick * 0.09;
      aimRig.position.y = 1.32 - reloadTilt * 0.14;
    }

    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      if (this.flashTimer <= 0) {
        if (ud?.muzzleFlash) ud.muzzleFlash.visible = false;
        if (ud?.muzzleLight) ud.muzzleLight.intensity = 0;
      }
    }
  }

  dispose(scene) {
    scene.remove(this.root);
    this.root.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
      }
    });
  }
}
