import * as THREE from 'three';
import { BOT_WAYPOINTS, COVER_POINTS, BOMB_SITES } from './config.js';

/**
 * Máquina de Estados Finita (FSM) para IA tática dos Bots:
 * - PATROL: navega por waypoints com desvio real de obstáculos (3 raycasts frontais)
 * - ENGAGE: strafe lateral dinâmico, agacha ocasionalmente, mantém distância ideal
 * - SEEK_COVER: recua para cobertura próxima quando com vida baixa (< 45 HP)
 * - OBJECTIVE: no Modo Bomba, avança para Site A/B (atacar) ou defende/desarma a bomba
 */
export class BotAIController {
  constructor(arena, raycaster) {
    this.arena = arena;
    this.raycaster = raycaster;
    this._tempOrigin = new THREE.Vector3();
    this._tempDir = new THREE.Vector3();
  }

  initBotState(bot) {
    bot.aiState = 'PATROL';
    bot.stateTimer = 0;
    bot.waypoint = this._pickRandomWaypoint();
    bot.coverPoint = null;
    bot.strafeDir = Math.random() > 0.5 ? 1 : -1;
    bot.strafeTimer = 1.2 + Math.random() * 1.6;
    bot.crouchTimer = 0;
    bot.isCrouching = false;
    bot.burstLeft = 0;
    bot.burstPause = 0;
    bot.lastPos = bot.pos.clone();
    bot.stuckTimer = 0;
    bot.targetPos = null;
    bot.vel = new THREE.Vector3(); // inércia suave para movimento natural
    bot.desiredYaw = bot.yaw;
  }

  // Interpola ângulo pelo menor caminho para rotação suave sem "trancos"
  _rotateTowards(current, target, maxStep) {
    let diff = target - current;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    if (Math.abs(diff) <= maxStep) return target;
    return current + Math.sign(diff) * maxStep;
  }

  _pickRandomWaypoint(near = null) {
    const waypoints = this.arena?.botWaypoints || BOT_WAYPOINTS;
    if (!near) {
      return waypoints[Math.floor(Math.random() * waypoints.length)];
    }
    const candidates = waypoints.filter((wp) => Math.hypot(wp.x - near.x, wp.z - near.z) > 4);
    const pool = candidates.length > 0 ? candidates : waypoints;
    return pool[Math.floor(Math.random() * pool.length)];
  }

  _pickCoverPoint(botPos, threatPos) {
    let best = COVER_POINTS[0];
    let bestScore = -Infinity;
    for (const cp of COVER_POINTS) {
      const distBot = Math.hypot(cp.x - botPos.x, cp.z - botPos.z);
      const distThreat = threatPos ? Math.hypot(cp.x - threatPos.x, cp.z - threatPos.z) : 10;
      // Prefere coberturas perto do bot mas mais distantes da ameaça
      const score = distThreat * 0.9 - distBot * 1.15 + Math.random() * 3;
      if (score > bestScore && distBot > 2.2) {
        bestScore = score;
        best = cp;
      }
    }
    return best;
  }

  hasLineOfSight(from, to) {
    const dir = this._tempDir.subVectors(to, from);
    const dist = dir.length();
    if (dist < 0.05) return true;
    dir.normalize();
    this.raycaster.set(from, dir);
    this.raycaster.far = dist - 0.2;
    const hits = this.raycaster.intersectObjects(this.arena.shootTargets, false);
    return hits.length === 0;
  }

  /**
   * 3 sensores frontais (centro, esquerda -32°, direita +32°) para desviar de paredes/barreiras.
   */
  _applyObstacleAvoidance(pos, desiredDir) {
    const probeDist = 2.0;
    const origin = this._tempOrigin.set(pos.x, pos.y + 0.9, pos.z);
    const baseAngle = Math.atan2(desiredDir.x, desiredDir.z);

    const cast = (angleOffset) => {
      const a = baseAngle + angleOffset;
      this._tempDir.set(Math.sin(a), 0, Math.cos(a));
      this.raycaster.set(origin, this._tempDir);
      this.raycaster.far = probeDist;
      const hits = this.raycaster.intersectObjects(this.arena.shootTargets, false);
      return hits.length > 0 ? hits[0].distance : probeDist + 1;
    };

    const centerHit = cast(0);
    if (centerHit < probeDist) {
      const leftClear = cast(0.58);
      const rightClear = cast(-0.58);
      const steerAngle = leftClear >= rightClear ? 0.95 : -0.95;
      const newAngle = baseAngle + steerAngle;
      return new THREE.Vector3(Math.sin(newAngle), 0, Math.cos(newAngle));
    }

    const leftHit = cast(0.52);
    const rightHit = cast(-0.52);
    if (leftHit < probeDist * 0.78 && leftHit < rightHit) {
      const a = baseAngle - 0.48;
      return new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
    }
    if (rightHit < probeDist * 0.78 && rightHit < leftHit) {
      const a = baseAngle + 0.48;
      return new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
    }

    return desiredDir;
  }

  /**
   * Atualiza um bot e retorna um evento de disparo se ele atirou neste frame.
   */
  updateBot(bot, dt, enemies, context) {
    if (!bot.alive) return null;

    const botEye = new THREE.Vector3(bot.pos.x, bot.pos.y + (bot.isCrouching ? 1.15 : 1.55), bot.pos.z);

    // 1. Encontra o inimigo visível mais próximo (com cache de 0.14s para cortar ~90% dos raycasts no 5x5)
    bot._losTimer = (bot._losTimer || 0) - dt;
    let bestTarget = null;
    let bestDist = Infinity;
    if (bot._losTimer > 0 && bot._cachedTarget && bot._cachedTarget.alive) {
      const dist = botEye.distanceTo(bot._cachedTarget.eyePos);
      if (dist <= bot.diff.sightRange) {
        bestTarget = bot._cachedTarget;
        bestDist = dist;
      }
    } else {
      bot._losTimer = 0.14 + Math.random() * 0.05;
      for (const enemy of enemies) {
        if (!enemy.alive) continue;
        const dist = botEye.distanceTo(enemy.eyePos);
        if (dist <= bot.diff.sightRange && dist < bestDist) {
          if (this.hasLineOfSight(botEye, enemy.eyePos)) {
            bestDist = dist;
            bestTarget = enemy;
          }
        }
      }
      bot._cachedTarget = bestTarget;
    }

    // 2. Transições da Máquina de Estados (FSM)
    bot.stateTimer += dt;
    if (bot.hp <= 42 && bestTarget && bot.aiState !== 'SEEK_COVER') {
      bot.aiState = 'SEEK_COVER';
      bot.coverPoint = this._pickCoverPoint(bot.pos, bestTarget.pos);
      bot.stateTimer = 0;
    } else if (bestTarget && bot.aiState !== 'SEEK_COVER') {
      bot.aiState = 'ENGAGE';
    } else if (!bestTarget && bot.aiState === 'ENGAGE') {
      bot.aiState = context.mode === 'bomb' ? 'OBJECTIVE' : 'PATROL';
      bot.stateTimer = 0;
    } else if (context.mode === 'bomb' && bot.aiState === 'PATROL') {
      bot.aiState = 'OBJECTIVE';
    }

    let desiredMove = new THREE.Vector3();
    let speedMult = 1.0;
    let fireEvent = null;
    let lookTargetYaw = bot.desiredYaw ?? bot.yaw;
    let turnRate = 8.5; // rad/s (patrulha mais natural)

    // 3. Executa o estado atual
    if (bot.aiState === 'SEEK_COVER') {
      const cp = bot.coverPoint || this._pickCoverPoint(bot.pos, bestTarget?.pos);
      const dx = cp.x - bot.pos.x;
      const dz = cp.z - bot.pos.z;
      const dist = Math.hypot(dx, dz);

      if (dist < 1.3 || bot.stateTimer > 3.2) {
        bot.isCrouching = true;
        if (bot.stateTimer > 2.4) {
          bot.isCrouching = false;
          bot.aiState = bestTarget ? 'ENGAGE' : 'PATROL';
          bot.stateTimer = 0;
        }
      } else {
        desiredMove.set(dx / dist, 0, dz / dist);
        speedMult = 1.18;
        bot.isCrouching = false;
      }

      if (bestTarget) {
        // Olha e dispara defensivamente enquanto recua para cobertura
        const tx = bestTarget.eyePos.x - bot.pos.x;
        const tz = bestTarget.eyePos.z - bot.pos.z;
        lookTargetYaw = Math.atan2(-tx, -tz);
        turnRate = 13.0;
        fireEvent = this._tryFire(bot, dt, botEye, bestTarget);
      }
    } else if (bot.aiState === 'ENGAGE' && bestTarget) {
      const tx = bestTarget.eyePos.x - bot.pos.x;
      const tz = bestTarget.eyePos.z - bot.pos.z;
      lookTargetYaw = Math.atan2(-tx, -tz);
      turnRate = 13.5;

      // Strafe dinâmico + distância ideal
      bot.strafeTimer -= dt;
      if (bot.strafeTimer <= 0) {
        bot.strafeDir *= -1;
        bot.strafeTimer = 1.0 + Math.random() * 1.4;
      }

      // Agacha ocasionalmente durante tiroteio para dificultar headshot
      bot.crouchTimer -= dt;
      if (bot.crouchTimer <= 0) {
        bot.isCrouching = Math.random() < 0.36;
        bot.crouchTimer = 0.9 + Math.random() * 1.3;
      }

      const toEnemy = new THREE.Vector3(tx, 0, tz).normalize();
      const right = new THREE.Vector3(-toEnemy.z, 0, toEnemy.x);
      desiredMove.addScaledVector(right, bot.strafeDir * 0.85);
      if (bestDist > 14.5) desiredMove.addScaledVector(toEnemy, 0.72);
      else if (bestDist < 6.2) desiredMove.addScaledVector(toEnemy, -0.68);
      if (bot.isCrouching) speedMult = 0.6;

      fireEvent = this._tryFire(bot, dt, botEye, bestTarget);
    } else if (bot.aiState === 'OBJECTIVE' && context.mode === 'bomb') {
      bot.isCrouching = false;
      let goal = null;

      if (context.bombPlanted && context.bombPos) {
        // Bomba plantada: defensores correm para desarmar, atacantes protegem
        goal = bot.team === 'blue' ? context.bombPos : this._pickCoverPoint(bot.pos, context.bombPos);
        speedMult = bot.team === 'blue' ? 1.15 : 0.95;
      } else {
        const siteKey = bot.assignedSite || 'A';
        goal = BOMB_SITES[siteKey];
      }

      if (goal) {
        const dx = goal.x - bot.pos.x;
        const dz = goal.z - bot.pos.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 1.8) {
          desiredMove.set(dx / dist, 0, dz / dist);
          lookTargetYaw = Math.atan2(-dx, -dz);
        } else {
          lookTargetYaw = bot.yaw + dt * 0.9;
        }
      }
      bot.fireCooldown = Math.max(bot.fireCooldown, bot.diff.reactionMs / 1000 * 0.45);
    } else {
      // PATROL
      bot.isCrouching = false;
      const wp = bot.waypoint || this._pickRandomWaypoint();
      const dx = wp.x - bot.pos.x;
      const dz = wp.z - bot.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 1.8) {
        bot.waypoint = this._pickRandomWaypoint(wp);
      } else {
        desiredMove.set(dx / dist, 0, dz / dist);
        lookTargetYaw = Math.atan2(-dx, -dz);
      }
      bot.fireCooldown = Math.max(bot.fireCooldown, bot.diff.reactionMs / 1000 * 0.45);
    }

    // 4. Aplica desvio de obstáculos com throttle leve (0.14s), aceleração/desaceleração suave e rotação gradual
    const targetVel = new THREE.Vector3();
    if (desiredMove.lengthSq() > 0.001) {
      desiredMove.normalize();
      bot._steerTimer = (bot._steerTimer || 0) - dt;
      let steered = desiredMove;
      if (bot._steerTimer <= 0 || !bot._cachedSteer) {
        bot._steerTimer = 0.14 + Math.random() * 0.04;
        steered = this._applyObstacleAvoidance(bot.pos, desiredMove);
        bot._cachedSteer = steered.clone();
      } else {
        steered = bot._cachedSteer;
      }
      const speed = bot.diff.moveSpeed * speedMult;
      targetVel.set(steered.x * speed, 0, steered.z * speed);
    }

    const velLerp = 1 - Math.exp(-(targetVel.lengthSq() > 0.01 ? 11.5 : 14.0) * dt);
    if (!bot.vel) bot.vel = new THREE.Vector3();
    bot.vel.lerp(targetVel, velLerp);

    const actualSpeed = Math.hypot(bot.vel.x, bot.vel.z);
    if (actualSpeed > 0.08) {
      bot.pos.x += bot.vel.x * dt;
      bot.pos.z += bot.vel.z * dt;
      this.arena.resolveHorizontalCollision(bot.pos, 0.45, bot.pos.y);

      const moved = bot.pos.distanceTo(bot.lastPos);
      if (moved < 0.012 * (dt * 60)) {
        bot.stuckTimer += dt;
        if (bot.stuckTimer > 0.65) {
          bot.stuckTimer = 0;
          bot.strafeDir *= -1;
          bot.waypoint = this._pickRandomWaypoint();
        }
      } else {
        bot.stuckTimer = 0;
      }
      bot.lastPos.copy(bot.pos);
    }

    bot.desiredYaw = lookTargetYaw;
    bot.yaw = this._rotateTowards(bot.yaw, lookTargetYaw, turnRate * dt);

    const floorY = this.arena.getFloorHeight(bot.pos.x, bot.pos.z, bot.pos.y);
    bot.pos.y = THREE.MathUtils.lerp(bot.pos.y, floorY, Math.min(1, dt * 10));

    bot.entity.setCrouching?.(bot.isCrouching);
    bot.entity.setNetworkTarget(bot.pos.x, bot.pos.y, bot.pos.z, bot.yaw, actualSpeed > 0.25);
    bot.entity.update(dt, true, 32);

    return fireEvent;
  }

  _tryFire(bot, dt, botEye, target) {
    bot.fireCooldown -= dt;
    if (bot.fireCooldown > 0) return null;

    bot.fireCooldown = (bot.diff.fireIntervalMs / 1000) * (0.78 + Math.random() * 0.45);
    const spread = bot.diff.spread * (bot.isCrouching ? 0.72 : 1.0);

    const dir = new THREE.Vector3().subVectors(target.eyePos, botEye).normalize();
    dir.x += (Math.random() - 0.5) * spread;
    dir.y += (Math.random() - 0.5) * spread * 0.6;
    dir.z += (Math.random() - 0.5) * spread;
    dir.normalize();

    return {
      bot,
      botEye,
      dir,
      target,
    };
  }
}
