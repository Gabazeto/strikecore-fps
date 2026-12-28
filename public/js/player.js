import * as THREE from 'three';
import { GAME_CONFIG } from './config.js';

/**
 * Controlador FPS tático (estilo CS / Rainbow Six / COD):
 * - Pointer Lock + sensibilidade reduzida em ADS
 * - WASD, Shift (corrida), Espaço (pulo), C/Ctrl (agachar)
 * - Q / E Lean (inclinar lateralmente atrás de coberturas com checagem de parede!)
 * - FOV dinâmico (ADS zoom / sprint), landing dip e recuo progressivo
 */
export class PlayerController {
  constructor(camera, arena, sound, weapon) {
    this.camera = camera;
    this.arena = arena;
    this.sound = sound;
    this.weapon = weapon;

    this.position = new THREE.Vector3(0, 0, 18); // pés
    this.velocity = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0;

    this.sensitivity = 1.0;
    this.isGrounded = true;
    this.wasGrounded = true;
    this.isCrouching = false;
    this.isSprinting = false;
    this.isSliding = false;
    this.slideTimer = 0;
    this.slideCooldown = 0;
    this.slideDir = new THREE.Vector3();
    this.prevCrouchPressed = false;
    this.isMoving = false;
    this.isAiming = false;
    this.strafeInput = 0;
    this.leanTarget = 0;
    this.leanAmount = 0;
    this.leanRay = new THREE.Ray();
    this.leanBounds = new THREE.Box3();
    this.leanHit = new THREE.Vector3();
    this.alive = true;

    this.eyeHeightCurrent = GAME_CONFIG.player.eyeHeight;
    this.cameraRecoilPitch = 0;
    this.cameraRecoilYaw = 0;
    this.strideProgress = 0.75;
    this.bobTimer = 0;

    this.keys = new Set();
    // Acumuladores de mouse bruto (Raw Input) — evita trabalho pesado dentro do evento mousemove
    this.pendingMouseX = 0;
    this.pendingMouseY = 0;
    // Vetores reutilizados por frame para evitar alocação/coleta de lixo (GC) ao girar rápido
    this._forward = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._moveDir = new THREE.Vector3();
    this.baseFov = 74;
    this.sprintFov = 79;
    this.slideFov = 84;
    this.adsFov = GAME_CONFIG.weapon.adsFov || 56;

    this.camera.rotation.order = 'YXZ';
    this._bindEvents();
  }

  _bindEvents() {
    this._onKeyDown = (e) => {
      this.keys.add(e.code);
    };
    this._onKeyUp = (e) => {
      this.keys.delete(e.code);
    };
    this._onMouseMove = (e) => {
      const locked = document.pointerLockElement;
      if (locked !== document.body && locked !== this.camera?.parent && locked !== document.querySelector('canvas')) {
        return;
      }
      if (!this.alive) return;
      // Apenas acumula o delta do mouse; a rotação e o sway são aplicados 1× por frame no update()
      this.pendingMouseX += e.movementX || 0;
      this.pendingMouseY += e.movementY || 0;
    };

    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('mousemove', this._onMouseMove);
    this._onBlur = () => this.clearInput();
    window.addEventListener('blur', this._onBlur);
  }

  setSensitivity(value) {
    this.sensitivity = value;
  }

  setAiming(aiming) {
    this.isAiming = Boolean(aiming);
    this.weapon?.setAiming(this.isAiming);
  }

  spawn(sp) {
    this.position.set(sp.x, sp.y || 0, sp.z);
    this.velocity.set(0, 0, 0);
    this.yaw = sp.yaw ?? 0;
    this.pitch = 0;
    this.cameraRecoilPitch = 0;
    this.cameraRecoilYaw = 0;
    this.leanAmount = 0;
    this.leanTarget = 0;
    this.isGrounded = true;
    this.wasGrounded = true;
    this.alive = true;
    this.isAiming = false;
    this.eyeHeightCurrent = GAME_CONFIG.player.eyeHeight;
    this.strideProgress = 0.75;
    this.syncCamera();
  }

  addRecoilKick(weaponSpec = null) {
    const rec = weaponSpec?.recoil || GAME_CONFIG.weapon.recoil;
    const adsDamp = this.weapon ? THREE.MathUtils.lerp(1.0, 0.56, this.weapon.adsAmount) : 1.0;
    this.cameraRecoilPitch = Math.min(rec.pitchMax, this.cameraRecoilPitch + rec.pitchKick * adsDamp);
    this.cameraRecoilYaw += (Math.random() - 0.5) * 2 * rec.yawRandom * adsDamp;
    this.cameraRecoilYaw = THREE.MathUtils.clamp(this.cameraRecoilYaw, -0.055, 0.055);
  }

  clearInput() {
    this.keys.clear();
    this.isMoving = false;
    this.isSprinting = false;
    this.isSliding = false;
    this.slideTimer = 0;
    this.isAiming = false;
    this.leanTarget = 0;
    this.strafeInput = 0;
    this.pendingMouseX = 0;
    this.pendingMouseY = 0;
    this.weapon?.setAiming(false);
  }

  update(dt, active) {
    if (!active || !this.alive) {
      this.isMoving = false;
      this.isSprinting = false;
      this.isSliding = false;
      this.strafeInput = 0;
      return;
    }

    const cfg = GAME_CONFIG.player;

    // Aplica o mouse acumulado uma única vez por frame (elimina stutter em mouses 1000Hz)
    if (this.pendingMouseX !== 0 || this.pendingMouseY !== 0) {
      const dx = this.pendingMouseX;
      const dy = this.pendingMouseY;
      this.pendingMouseX = 0;
      this.pendingMouseY = 0;

      const spec = this.weapon?.getActiveSpec?.();
      const adsSens = spec?.adsSensMultiplier ?? GAME_CONFIG.weapon.adsSensMultiplier;
      const adsFactor = this.weapon
        ? THREE.MathUtils.lerp(1.0, adsSens, this.weapon.adsAmount)
        : 1.0;
      const sens = 0.0022 * this.sensitivity * adsFactor;
      this.yaw -= dx * sens;
      this.pitch -= dy * sens;
      this.pitch = THREE.MathUtils.clamp(this.pitch, -Math.PI * 0.48, Math.PI * 0.48);

      if (this.weapon) {
        this.weapon.addMouseSway(dx, dy);
      }
    }

    // Direção relativa ao yaw da câmera (vetores reutilizados sem gerar lixo de memória)
    const forward = this._forward.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = this._right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));

    const moveDir = this._moveDir.set(0, 0, 0);
    let strafe = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) moveDir.add(forward);
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) moveDir.sub(forward);
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) {
      moveDir.add(right);
      strafe += 1;
    }
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) {
      moveDir.sub(right);
      strafe -= 1;
    }
    this.strafeInput = strafe;

    const hasInput = moveDir.lengthSq() > 0.0001;
    if (hasInput) moveDir.normalize();

    const crouchPressed = this.keys.has('KeyC') || this.keys.has('ControlLeft');
    const crouchJustPressed = crouchPressed && !this.prevCrouchPressed;
    this.prevCrouchPressed = crouchPressed;

    const wantsSprint = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');

    // Deslize rápido (SkillWarz slide): apertar C/Ctrl correndo com Shift no chão!
    if (this.slideCooldown > 0) this.slideCooldown = Math.max(0, this.slideCooldown - dt);
    if (
      crouchJustPressed &&
      this.isGrounded &&
      !this.isSliding &&
      this.slideCooldown <= 0 &&
      wantsSprint &&
      hasInput
    ) {
      this.isSliding = true;
      this.slideTimer = cfg.slideDurationSec;
      this.slideCooldown = cfg.slideDurationSec + cfg.slideCooldownSec;
      this.slideDir.copy(moveDir);
      this.sound.playSlide?.();
    }

    if (this.isSliding) {
      this.slideTimer -= dt;
      if (this.slideTimer <= 0 || !this.isGrounded) {
        this.isSliding = false;
      }
    }

    this.isCrouching = crouchPressed || this.isSliding;
    this.isSprinting = wantsSprint && hasInput && !this.isCrouching && !this.isAiming && !this.isSliding;

    this.leanTarget = this.isSliding ? 0 : Number(this.keys.has('KeyE')) - Number(this.keys.has('KeyQ'));
    this.leanAmount = THREE.MathUtils.lerp(this.leanAmount, this.leanTarget, 1 - Math.exp(-14 * dt));

    if (this.isSliding) {
      const k = Math.max(0.45, this.slideTimer / cfg.slideDurationSec);
      const slideSpd = cfg.slideSpeed * k;
      this.velocity.x = this.slideDir.x * slideSpd;
      this.velocity.z = this.slideDir.z * slideSpd;
    } else {
      const targetSpeed = this.isCrouching
        ? cfg.crouchSpeed
        : this.isAiming
        ? cfg.adsSpeed
        : this.isSprinting
        ? cfg.sprintSpeed
        : cfg.walkSpeed;

      if (this.isGrounded && !hasInput) {
        this.velocity.x = 0;
        this.velocity.z = 0;
      } else if (this.isGrounded) {
        // Atrito no plano horizontal e aceleração limitada na direção desejada.
        const drag = Math.exp(-10 * dt);
        this.velocity.x *= drag;
        this.velocity.z *= drag;
        const along = this.velocity.x * moveDir.x + this.velocity.z * moveDir.z;
        const impulse = Math.min(targetSpeed - along, targetSpeed * 15 * dt);
        this.velocity.x += moveDir.x * impulse;
        this.velocity.z += moveDir.z * impulse;
        const speed = Math.hypot(this.velocity.x, this.velocity.z);
        if (speed > targetSpeed) {
          this.velocity.x *= targetSpeed / speed;
          this.velocity.z *= targetSpeed / speed;
        }
      } else {
        const blend = 1 - Math.exp(-5.8 * dt);
        this.velocity.x = THREE.MathUtils.lerp(this.velocity.x, moveDir.x * targetSpeed, blend);
        this.velocity.z = THREE.MathUtils.lerp(this.velocity.z, moveDir.z * targetSpeed, blend);
      }
    }

    // Pulo ágil (cancela slide com impulso extra!)
    if (this.keys.has('Space') && this.isGrounded) {
      this.velocity.y = cfg.jumpSpeed;
      this.isGrounded = false;
      this.isSliding = false;
      this.sound.playJump();
    }

    const prevVelY = this.velocity.y;
    const previousX = this.position.x;
    const previousZ = this.position.z;
    let landed = false;
    this.velocity.y -= cfg.gravity * dt;

    // Movimento horizontal + colisão AABB
    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;
    this.arena.resolveHorizontalCollision(this.position, cfg.radius, this.position.y);

    // Movimento vertical + piso/rampas
    this.position.y += this.velocity.y * dt;
    const floorY = this.arena.getFloorHeight(this.position.x, this.position.z, this.position.y);

    if (this.position.y <= floorY) {
      this.position.y = floorY;
      this.velocity.y = 0;
      this.isGrounded = true;
      if (!this.wasGrounded && prevVelY < -3.5) {
        this.weapon?.triggerLandingDip(Math.min(1.4, -prevVelY / 8));
        this.sound.playFootstep({
          speed: -prevVelY,
          crouching: this.isCrouching,
          landing: true,
        });
        landed = true;
      }
    } else if (this.isGrounded && this.position.y - floorY <= cfg.stepHeight && this.velocity.y <= 0) {
      this.position.y = floorY;
      this.velocity.y = 0;
    } else {
      this.isGrounded = false;
    }
    this.wasGrounded = this.isGrounded;

    // Transição de postura e recuperação de recoil
    const targetEye = this.isSliding
      ? cfg.slideEyeHeight
      : this.isCrouching
      ? cfg.crouchEyeHeight
      : cfg.eyeHeight;
    this.eyeHeightCurrent = THREE.MathUtils.lerp(this.eyeHeightCurrent, targetEye, Math.min(1, dt * 15));
    this.cameraRecoilPitch = THREE.MathUtils.lerp(this.cameraRecoilPitch, 0, Math.min(1, dt * 11));
    this.cameraRecoilYaw = THREE.MathUtils.lerp(this.cameraRecoilYaw, 0, Math.min(1, dt * 11));

    // FOV dinâmico (ADS zoom vs normal vs corrida vs slide!)
    const adsAmt = this.weapon ? this.weapon.adsAmount : 0;
    const activeAdsFov = this.weapon?.getActiveSpec?.()?.hasScope && this.sniperZoom2
      ? (this.weapon.getActiveSpec().adsFovZoom2 || 10)
      : (this.weapon?.getActiveSpec?.()?.adsFov ?? this.adsFov);
    const nonAdsFov = this.isSliding ? this.slideFov : this.isSprinting ? this.sprintFov : this.baseFov;
    const targetFov = THREE.MathUtils.lerp(nonAdsFov, activeAdsFov, adsAmt);
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, Math.min(1, dt * 13));
      this.camera.updateProjectionMatrix();
    }

    // Passos + balanço mais pesado e natural (estilo CS / R6 / COD)
    const traveled = Math.hypot(this.position.x - previousX, this.position.z - previousZ);
    const horizSpeed = dt > 0 ? traveled / dt : 0;
    this.isMoving = horizSpeed > 0.12;
    if (dt > 0 && !this.isSliding) {
      this.velocity.x = (this.position.x - previousX) / dt;
      this.velocity.z = (this.position.z - previousZ) / dt;
    }
    if (this.isGrounded && horizSpeed > 1.2 && !this.isSliding && !landed) {
      const stepLength = this.isCrouching ? 1.85 : this.isSprinting ? 2.85 : 2.55;
      const cycle = traveled / stepLength;
      this.bobTimer += cycle * Math.PI;
      this.strideProgress += cycle;
      if (this.strideProgress >= 1) {
        this.strideProgress %= 1;
        this.sound.playFootstep({ speed: horizSpeed, crouching: this.isCrouching, sprinting: this.isSprinting });
      }
    } else {
      this.strideProgress = landed ? 0 : 0.75;
    }

    this.syncCamera(horizSpeed);
  }

  syncCamera(horizSpeed = 0) {
    const cfg = GAME_CONFIG.player;
    const adsDamp = this.weapon ? 1 - this.weapon.adsAmount * 0.72 : 1;
    const bobOffset =
      this.isGrounded && horizSpeed > 1.2 && !this.isSliding
        ? Math.sin(this.bobTimer) * (this.isSprinting ? 0.032 : 0.019) * adsDamp
        : 0;

    const camPos = this.camera.position.set(
      this.position.x,
      this.position.y + this.eyeHeightCurrent + bobOffset,
      this.position.z
    );

    if (Math.abs(this.leanAmount) > 0.001) {
      const sign = Math.sign(this.leanAmount);
      const ray = this.leanRay;
      ray.origin.copy(camPos);
      ray.direction.set(sign * Math.cos(this.yaw), 0, -sign * Math.sin(this.yaw));
      let distance = Math.abs(this.leanAmount) * cfg.leanOffset;
      const margin = 0.13;
      for (const c of this.arena.colliders) {
        if (camPos.y < c.minY - margin || camPos.y > c.maxY + margin) continue;
        this.leanBounds.min.set(c.minX - margin, c.minY - margin, c.minZ - margin);
        this.leanBounds.max.set(c.maxX + margin, c.maxY + margin, c.maxZ + margin);
        if (this.leanBounds.containsPoint(camPos)) {
          distance = 0;
          break;
        }
        if (ray.intersectBox(this.leanBounds, this.leanHit)) {
          distance = Math.min(distance, camPos.distanceTo(this.leanHit));
        }
      }
      camPos.addScaledVector(ray.direction, distance);
      this.leanAmount = sign * distance / cfg.leanOffset;
    } else {
      this.leanAmount = 0;
    }
    this.camera.rotation.y = this.yaw + this.cameraRecoilYaw;
    this.camera.rotation.x = THREE.MathUtils.clamp(
      this.pitch + this.cameraRecoilPitch,
      -Math.PI * 0.49,
      Math.PI * 0.49
    );
    const slideRoll = this.isSliding ? 0.085 : 0;
    this.camera.rotation.z = -this.leanAmount * cfg.leanRoll + slideRoll;
  }

  getMoveSpeedRatio() {
    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    return Math.min(1, speed / GAME_CONFIG.player.sprintSpeed);
  }

  getEyePosition() {
    return this.camera.position.clone();
  }

  destroy() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('mousemove', this._onMouseMove);
    window.removeEventListener('blur', this._onBlur);
  }
}
