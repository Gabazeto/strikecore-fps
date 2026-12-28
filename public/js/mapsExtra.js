import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { GAME_CONFIG } from './config.js';
import { getDirtPBR, getConcretePBR, getCrateWoodPBR, getRustedMetalPBR } from './pbrTextures.js';
import { SUN_POSITION } from './visualEffects.js';

/**
 * Catálogo oficial de mapas jogáveis do STRIKECORE.
 */
export const MAPS_CATALOG = {
  arena: {
    id: 'arena',
    name: 'ARENA CLÁSSICA',
    subtitle: '48×48m • Pátio Industrial',
    desc: 'Mapa simétrico original com plataforma central elevada e rotas rápidas.',
  },
  warzone: {
    id: 'warzone',
    name: 'ZONA DE GUERRA',
    subtitle: '92×92m • Aberto / Sniper',
    desc: 'Campo aberto com trincheiras, sacos de areia, caminhão militar e longas linhas de tiro para Sniper.',
  },
  building: {
    id: 'building',
    name: 'EDIFÍCIO / PRÉDIO',
    subtitle: '60×48m • Interior 2 Andares',
    desc: 'Combate tático fechado estilo Rainbow Six com corredores, salas, pilares e mezanino superior.',
  },
};

/**
 * Helper compartilhado para criar colisores, alvos de tiro, rampas e marcadores de bomb site.
 */
function createMapBuilder(scene, { width, depth, fogColor, fogDensity, hemiSky, hemiGround, hemiInt, sunInt, sunPos = SUN_POSITION, shadowSize = 1024, shadowHalf = 36 }) {
  const arenaGroup = new THREE.Group();
  const colliders = [];
  const ramps = [];
  const shootTargets = [];
  const halfX = width / 2;
  const halfZ = depth / 2;

  function addBox({ x, y = 0, z, w, h, d, mat, bevel = 0, castShadow = true, receiveShadow = true, collider = true, shootable = true, surface = 'concrete', rotY = 0 }) {
    const geo = bevel > 0 && Math.min(w, h, d) > bevel * 3
      ? new RoundedBoxGeometry(w, h, d, 2, bevel)
      : new THREE.BoxGeometry(w, h, d);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y + h / 2, z);
    mesh.rotation.y = rotY;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    mesh.frustumCulled = true;
    mesh.userData.surface = surface;
    arenaGroup.add(mesh);

    if (shootable) shootTargets.push(mesh);
    if (collider) {
      const cos = Math.abs(Math.cos(rotY));
      const sin = Math.abs(Math.sin(rotY));
      const hw = (w * cos + d * sin) * 0.5;
      const hd = (w * sin + d * cos) * 0.5;
      colliders.push({
        minX: x - hw,
        maxX: x + hw,
        minY: y,
        maxY: y + h,
        minZ: z - hd,
        maxZ: z + hd,
      });
    }
    return mesh;
  }

  function addRamp({ x, yBase = 0, z, w, d, height, dir, mat }) {
    // rampa visual usando vértices simples de prisma inclinado
    const shape = new THREE.Shape();
    const len = dir === '+x' || dir === '-x' ? w : d;
    shape.moveTo(0, 0);
    shape.lineTo(len, 0);
    if (dir === '+x' || dir === '+z') {
      shape.lineTo(len, height);
    } else {
      shape.lineTo(0, height);
    }
    shape.closePath();
    const extrudeWidth = dir === '+x' || dir === '-x' ? d : w;
    const geo = new THREE.ExtrudeGeometry(shape, { depth: extrudeWidth, bevelEnabled: false });
    geo.translate(-len / 2, 0, -extrudeWidth / 2);
    if (dir === '+z' || dir === '-z') {
      geo.rotateY(-Math.PI / 2);
    }
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, yBase, z);
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    mesh.frustumCulled = true;
    arenaGroup.add(mesh);
    shootTargets.push(mesh);
    ramps.push({
      minX: x - w / 2,
      maxX: x + w / 2,
      minZ: z - d / 2,
      maxZ: z + d / 2,
      minY: yBase,
      maxY: yBase + height,
      dir,
    });
  }

  function addBombSites(sites) {
    const bombGroup = new THREE.Group();
    for (const s of Object.values(sites)) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(s.radius - 0.18, s.radius, 32),
        new THREE.MeshBasicMaterial({ color: s.id === 'A' ? 0xf59e0b : 0x38bdf8, side: THREE.DoubleSide })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(s.x, (s.y || 0) + 0.03, s.z);
      bombGroup.add(ring);

      const canvas = document.createElement('canvas');
      canvas.width = 128;
      canvas.height = 128;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = s.id === 'A' ? 'rgba(245, 158, 11, 0.92)' : 'rgba(56, 189, 248, 0.92)';
      ctx.font = '900 86px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(s.id, 64, 68);
      const tex = new THREE.CanvasTexture(canvas);
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true }));
      sprite.position.set(s.x, (s.y || 0) + 2.6, s.z);
      sprite.scale.set(2.1, 2.1, 1);
      bombGroup.add(sprite);
    }
    bombGroup.visible = false;
    arenaGroup.add(bombGroup);

    const bombProp = new THREE.Group();
    const c4Body = new THREE.Mesh(
      new RoundedBoxGeometry(0.46, 0.14, 0.34, 2, 0.03),
      new THREE.MeshStandardMaterial({ color: 0x3b3530, roughness: 0.72, metalness: 0.35 })
    );
    c4Body.position.y = 0.07;
    bombProp.add(c4Body);
    const c4LedMat = new THREE.MeshBasicMaterial({ color: 0xff3b30 });
    const c4Led = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), c4LedMat);
    c4Led.position.set(0.11, 0.16, 0);
    bombProp.add(c4Led);
    bombProp.visible = false;
    arenaGroup.add(bombProp);

    return { bombGroup, bombProp, c4LedMat };
  }

  // Iluminação otimizada
  const hemiLight = new THREE.HemisphereLight(hemiSky, hemiGround, hemiInt);
  hemiLight.position.set(0, 42, 0);
  arenaGroup.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xffe4bc, sunInt);
  sunLight.position.copy(sunPos);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(shadowSize, shadowSize);
  sunLight.shadow.camera.near = 6;
  sunLight.shadow.camera.far = 120;
  sunLight.shadow.camera.left = -shadowHalf;
  sunLight.shadow.camera.right = shadowHalf;
  sunLight.shadow.camera.top = shadowHalf;
  sunLight.shadow.camera.bottom = -shadowHalf;
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.normalBias = 0.04;
  sunLight.shadow.radius = 1.4;
  arenaGroup.add(sunLight);

  scene.fog = new THREE.FogExp2(fogColor, fogDensity);
  const dustClock = { value: 0 };

  function finalize(id, name, { bombSites, teamBases, spawnPoints, botWaypoints, extraFloorCheck }) {
    const { bombGroup, bombProp, c4LedMat } = addBombSites(bombSites);
    scene.add(arenaGroup);

    function getFloorHeight(x, z, feetY) {
      let highest = 0;
      const stepAllowance = GAME_CONFIG.player.stepHeight + 0.2;

      for (const r of ramps) {
        if (x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ) {
          let t = 0;
          if (r.dir === '+x') t = (x - r.minX) / (r.maxX - r.minX);
          else if (r.dir === '-x') t = (r.maxX - x) / (r.maxX - r.minX);
          else if (r.dir === '+z') t = (z - r.minZ) / (r.maxZ - r.minZ);
          else t = (r.maxZ - z) / (r.maxZ - r.minZ);
          const ry = r.minY + Math.max(0, Math.min(1, t)) * (r.maxY - r.minY);
          if (ry <= feetY + stepAllowance && ry > highest) highest = ry;
        }
      }

      if (extraFloorCheck) {
        const eh = extraFloorCheck(x, z, feetY, stepAllowance);
        if (eh > highest) highest = eh;
      }

      for (const c of colliders) {
        if (x >= c.minX && x <= c.maxX && z >= c.minZ && z <= c.maxZ) {
          if (c.maxY <= feetY + stepAllowance && c.maxY > highest) {
            highest = c.maxY;
          }
        }
      }
      return highest;
    }

    function resolveHorizontalCollision(pos, radius, feetY, eyeY) {
      for (const c of colliders) {
        if (c.maxY <= feetY + GAME_CONFIG.player.stepHeight) continue;
        if (c.minY >= eyeY) continue;
        if (
          pos.x + radius > c.minX &&
          pos.x - radius < c.maxX &&
          pos.z + radius > c.minZ &&
          pos.z - radius < c.maxZ
        ) {
          const left = pos.x + radius - c.minX;
          const right = c.maxX - (pos.x - radius);
          const front = pos.z + radius - c.minZ;
          const back = c.maxZ - (pos.z - radius);
          const minEdge = Math.min(left, right, front, back);
          if (minEdge === left) pos.x = c.minX - radius;
          else if (minEdge === right) pos.x = c.maxX + radius;
          else if (minEdge === front) pos.z = c.minZ - radius;
          else pos.z = c.maxZ + radius;
        }
      }
      const bx = halfX - radius - 0.8;
      const bz = halfZ - radius - 0.8;
      pos.x = Math.max(-bx, Math.min(bx, pos.x));
      pos.z = Math.max(-bz, Math.min(bz, pos.z));
    }

    return {
      id,
      name,
      group: arenaGroup,
      sunLight,
      dustClock,
      colliders,
      ramps,
      shootTargets,
      bombSites,
      teamBases,
      spawnPoints,
      botWaypoints,
      getFloorHeight,
      resolveHorizontalCollision,
      setBombSitesVisible(visible) {
        bombGroup.visible = Boolean(visible);
      },
      setBombProp(visible, pos = null, blinkOn = false) {
        bombProp.visible = Boolean(visible);
        if (pos) bombProp.position.set(pos.x, pos.y || 0, pos.z);
        c4LedMat.color.setHex(blinkOn ? 0xff3b30 : 0x451210);
      },
    };
  }

  return { arenaGroup, colliders, shootTargets, addBox, addRamp, finalize, halfX, halfZ };
}

/**
 * MAPA 2: ZONA DE GUERRA (92×92m)
 * Trincheiras, sacos de areia, crateras, paredes destruídas, caminhão militar e longas linhas para Sniper.
 */
export function buildWarzoneMap(scene) {
  const b = createMapBuilder(scene, {
    width: 92,
    depth: 92,
    fogColor: 0xd3c4ab,
    fogDensity: 0.0062,
    hemiSky: 0xdbeeff,
    hemiGround: 0x6f583e,
    hemiInt: 0.72,
    sunInt: 2.35,
    sunPos: new THREE.Vector3(38, 34, 24),
    shadowSize: 1024,
    shadowHalf: 44,
  });

  const groundMat = new THREE.MeshStandardMaterial({ ...getDirtPBR([16, 16]), color: 0xb29d7f, roughness: 0.96 });
  const sandbagMat = new THREE.MeshStandardMaterial({ ...getConcretePBR('#c7ae84', [2, 1], false), roughness: 0.95 });
  const concMat = new THREE.MeshStandardMaterial({ ...getConcretePBR('#8f8a80', [3, 1], true), roughness: 0.88 });
  const blueTrimMat = new THREE.MeshStandardMaterial({ ...getConcretePBR('#3b6e9c', [2, 1], false), roughness: 0.8 });
  const redTrimMat = new THREE.MeshStandardMaterial({ ...getConcretePBR('#a64438', [2, 1], false), roughness: 0.8 });
  const militaryMat = new THREE.MeshStandardMaterial({ ...getRustedMetalPBR('#4a573d'), roughness: 0.72, metalness: 0.35 });
  const woodMat = new THREE.MeshStandardMaterial({ ...getCrateWoodPBR('#806142', '#9c7848'), roughness: 0.9 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x2a2724, roughness: 0.9 });

  // Solo amplo de terra e areia
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(92, 92), groundMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  floor.userData.surface = 'dirt';
  b.arenaGroup.add(floor);
  b.shootTargets.push(floor);

  // Perímetro alto murado com aberturas visuais de concreto
  const wallH = 6.2;
  b.addBox({ x: 0, z: -45.5, w: 92, h: wallH, d: 1.4, mat: concMat });
  b.addBox({ x: 0, z: 45.5, w: 92, h: wallH, d: 1.4, mat: concMat });
  b.addBox({ x: -45.5, z: 0, w: 1.4, h: wallH, d: 92, mat: concMat });
  b.addBox({ x: 45.5, z: 0, w: 1.4, h: wallH, d: 92, mat: concMat });

  // Bunkers das Bases (Azul Norte / Vermelho Sul)
  const buildBaseBunker = (zSign, trimMat) => {
    const bz = zSign * 36;
    b.addBox({ x: -12, z: bz - zSign * 4, w: 11, h: 3.8, d: 1.2, mat: concMat });
    b.addBox({ x: 12, z: bz - zSign * 4, w: 11, h: 3.8, d: 1.2, mat: concMat });
    b.addBox({ x: 0, z: bz - zSign * 7, w: 8, h: 1.35, d: 1.1, mat: sandbagMat, bevel: 0.08 });
    b.addBox({ x: 0, y: 3.6, z: bz + zSign * 1.5, w: 26, h: 0.45, d: 7, mat: trimMat, collider: false });
    // Muros de saída com linha de visão controlada
    b.addBox({ x: -17, z: bz, w: 1.2, h: 3.2, d: 8.5, mat: trimMat });
    b.addBox({ x: 17, z: bz, w: 1.2, h: 3.2, d: 8.5, mat: trimMat });
  };
  buildBaseBunker(-1, blueTrimMat);
  buildBaseBunker(1, redTrimMat);

  // Carcaça de Caminhão Militar no centro (cobertura icônica + linha de Sniper nas laterais)
  const truck = new THREE.Group();
  truck.position.set(-2.5, 0, 0);
  truck.rotation.y = 0.24;
  const cab = new THREE.Mesh(new RoundedBoxGeometry(2.8, 2.3, 3.0, 2, 0.12), militaryMat);
  cab.position.set(0, 1.85, -3.2);
  cab.castShadow = true;
  truck.add(cab);
  const bed = new THREE.Mesh(new RoundedBoxGeometry(3.0, 1.8, 5.6, 2, 0.1), militaryMat);
  bed.position.set(0, 1.9, 1.4);
  bed.castShadow = true;
  truck.add(bed);
  const tarp = new THREE.Mesh(new RoundedBoxGeometry(2.8, 1.0, 5.2, 2, 0.2), sandbagMat);
  tarp.position.set(0, 3.1, 1.4);
  tarp.castShadow = true;
  truck.add(tarp);
  for (const wx of [-1.45, 1.45]) {
    for (const wz of [-3.3, 0.2, 2.8]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.44, 12), darkMat);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(wx, 0.62, wz);
      wheel.castShadow = true;
      truck.add(wheel);
    }
  }
  b.arenaGroup.add(truck);
  b.shootTargets.push(cab, bed, tarp);
  b.colliders.push({ minX: -4.4, maxX: -0.6, minY: 0, maxY: 3.6, minZ: -5.2, maxZ: 4.6 });

  // Linhas de trincheiras / sacos de areia simétricos
  const sandRows = [
    [-16, -15, 7, 1.25, 1.0],
    [16, -15, 7, 1.25, 1.0],
    [-16, 15, 7, 1.25, 1.0],
    [16, 15, 7, 1.25, 1.0],
    [-28, -4, 1.1, 1.3, 9],
    [-28, 10, 1.1, 1.3, 9],
    [28, -4, 1.1, 1.3, 9],
    [28, 10, 1.1, 1.3, 9],
    [9, -7, 6.5, 1.25, 1.0],
    [9, 7, 6.5, 1.25, 1.0],
  ];
  for (const [x, z, w, h, d] of sandRows) {
    b.addBox({ x, z, w, h, d, mat: sandbagMat, bevel: 0.12 });
  }

  // Paredes destruídas / ruínas táticas nas rotas médias (ideal para Rifle/Sniper)
  const ruins = [
    [-24, -22, 8.5, 3.6, 1.1],
    [24, -22, 8.5, 3.6, 1.1],
    [-24, 22, 8.5, 3.6, 1.1],
    [24, 22, 8.5, 3.6, 1.1],
    [-34, 0, 1.2, 4.4, 12],
    [34, 0, 1.2, 4.4, 12],
    [0, -18, 9, 2.2, 1.0],
    [0, 18, 9, 2.2, 1.0],
  ];
  for (const [x, z, w, h, d] of ruins) {
    b.addBox({ x, z, w, h, d, mat: concMat });
  }

  // Caixas militares e barricadas extras nos bomb sites A e B
  for (const [x, z, w, h, d] of [
    [-27, -2, 2.4, 1.9, 2.4],
    [-22, 4, 2.0, 1.4, 2.0],
    [27, 2, 2.4, 1.9, 2.4],
    [22, -4, 2.0, 1.4, 2.0],
    [13, -1, 2.2, 1.5, 2.2],
    [-12, 11, 2.2, 1.5, 2.2],
    [12, -11, 2.2, 1.5, 2.2],
  ]) {
    b.addBox({ x, z, w, h, d, mat: woodMat, surface: 'wood' });
  }

  // Crateras escuras decorativas (sem atrapalhar movimento)
  for (const [cx, cz, cr] of [[-11, -18, 3.2], [11, 18, 3.0], [18, -2, 2.6], [-18, 12, 2.8]]) {
    const crater = new THREE.Mesh(new THREE.CircleGeometry(cr, 18), darkMat);
    crater.rotation.x = -Math.PI / 2;
    crater.position.set(cx, 0.02, cz);
    crater.receiveShadow = true;
    b.arenaGroup.add(crater);
  }

  // Ninhos de Sniper elevados nas bordas leste/oeste
  b.addBox({ x: -39, y: 0, z: -18, w: 7, h: 2.2, d: 8, mat: concMat });
  b.addRamp({ x: -39, yBase: 0, z: -11, w: 5, d: 6, height: 2.2, dir: '-z', mat: woodMat });
  b.addBox({ x: 39, y: 0, z: 18, w: 7, h: 2.2, d: 8, mat: concMat });
  b.addRamp({ x: 39, yBase: 0, z: 11, w: 5, d: 6, height: 2.2, dir: '+z', mat: woodMat });

  const bombSites = {
    A: { id: 'A', x: -24, y: 0, z: 0, radius: 4.2, label: 'SITE A' },
    B: { id: 'B', x: 24, y: 0, z: 0, radius: 4.2, label: 'SITE B' },
  };
  const teamBases = {
    blue: [
      { x: -6, y: 0, z: -38, yaw: Math.PI },
      { x: -3, y: 0, z: -38, yaw: Math.PI },
      { x: 0, y: 0, z: -38, yaw: Math.PI },
      { x: 3, y: 0, z: -38, yaw: Math.PI },
      { x: 6, y: 0, z: -38, yaw: Math.PI },
    ],
    red: [
      { x: -6, y: 0, z: 38, yaw: 0 },
      { x: -3, y: 0, z: 38, yaw: 0 },
      { x: 0, y: 0, z: 38, yaw: 0 },
      { x: 3, y: 0, z: 38, yaw: 0 },
      { x: 6, y: 0, z: 38, yaw: 0 },
    ],
  };
  const spawnPoints = [
    { x: -32, y: 0, z: -34, yaw: -Math.PI * 0.75 },
    { x: 32, y: 0, z: 34, yaw: Math.PI * 0.25 },
    { x: 32, y: 0, z: -34, yaw: Math.PI * 0.75 },
    { x: -32, y: 0, z: 34, yaw: -Math.PI * 0.25 },
    { x: 0, y: 0, z: -36, yaw: Math.PI },
    { x: 0, y: 0, z: 36, yaw: 0 },
    { x: -38, y: 0, z: 0, yaw: -Math.PI * 0.5 },
    { x: 38, y: 0, z: 0, yaw: Math.PI * 0.5 },
  ];
  const botWaypoints = [
    { x: -24, y: 0, z: 0 }, { x: 24, y: 0, z: 0 },
    { x: 0, y: 0, z: -14 }, { x: 0, y: 0, z: 14 },
    { x: -16, y: 0, z: -22 }, { x: 16, y: 0, z: -22 },
    { x: -16, y: 0, z: 22 }, { x: 16, y: 0, z: 22 },
    { x: -32, y: 0, z: -12 }, { x: 32, y: 0, z: 12 },
  ];

  return b.finalize('warzone', 'ZONA DE GUERRA', { bombSites, teamBases, spawnPoints, botWaypoints });
}

/**
 * MAPA 3: EDIFÍCIO / PRÉDIO (60×48m — Interior Fechado 2 Andares, estilo Rainbow Six)
 * Salas interligadas, corredores, pilares de concreto, portas e mezanino acessível por 2 rampas.
 */
export function buildBuildingMap(scene) {
  const b = createMapBuilder(scene, {
    width: 60,
    depth: 48,
    fogColor: 0x2a313a,
    fogDensity: 0.0045,
    hemiSky: 0xdce6f2,
    hemiGround: 0x3a3f46,
    hemiInt: 0.98,
    sunInt: 1.05,
    sunPos: new THREE.Vector3(16, 28, 12),
    shadowSize: 1024,
    shadowHalf: 34,
  });

  const floorMat = new THREE.MeshStandardMaterial({ ...getConcretePBR('#6b7178', [8, 8], false), roughness: 0.85 });
  const wallMat = new THREE.MeshStandardMaterial({ ...getConcretePBR('#c4cad0', [4, 2], false), roughness: 0.9 });
  const pillarMat = new THREE.MeshStandardMaterial({ ...getConcretePBR('#4c535b', [1, 2], true), roughness: 0.82 });
  const ceilingMat = new THREE.MeshStandardMaterial({ color: 0x343a42, roughness: 0.95 });
  const blueMat = new THREE.MeshStandardMaterial({ ...getConcretePBR('#3b6fa1', [3, 1], false), roughness: 0.8 });
  const redMat = new THREE.MeshStandardMaterial({ ...getConcretePBR('#a84339', [3, 1], false), roughness: 0.8 });
  const crateMat = new THREE.MeshStandardMaterial({ ...getCrateWoodPBR('#876744', '#b48b54'), roughness: 0.88 });
  const upperFloorMat = new THREE.MeshStandardMaterial({ ...getConcretePBR('#5d646d', [3, 4], false), roughness: 0.84 });

  // Piso térreo
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 48), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  floor.userData.surface = 'concrete';
  b.arenaGroup.add(floor);
  b.shootTargets.push(floor);

  // Teto limpo e luminoso (altura 7.2m)
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(60, 48), ceilingMat);
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = 7.2;
  b.arenaGroup.add(ceiling);

  // Painéis de luz fluorescente no teto (leitura limpa de interior)
  const lightStripMat = new THREE.MeshBasicMaterial({ color: 0xf4f8ff });
  for (const lx of [-18, -6, 6, 18]) {
    for (const lz of [-14, 0, 14]) {
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 0.55), lightStripMat);
      strip.rotation.x = Math.PI / 2;
      strip.position.set(lx, 7.16, lz);
      b.arenaGroup.add(strip);
    }
  }

  // Paredes externas do prédio
  const h = 7.2;
  b.addBox({ x: 0, z: -23.6, w: 60, h, d: 1.0, mat: wallMat });
  b.addBox({ x: 0, z: 23.6, w: 60, h, d: 1.0, mat: wallMat });
  b.addBox({ x: -29.6, z: 0, w: 1.0, h, d: 48, mat: wallMat });
  b.addBox({ x: 29.6, z: 0, w: 1.0, h, d: 48, mat: wallMat });

  // Divisórias das Bases Azul (Norte) e Vermelha (Sul) com 3 passagens de porta cada
  for (const zSign of [-1, 1]) {
    const z = zSign * 14.5;
    const mat = zSign < 0 ? blueMat : redMat;
    b.addBox({ x: -21, z, w: 12, h: 3.5, d: 0.7, mat });
    b.addBox({ x: -7, z, w: 8, h: 3.5, d: 0.7, mat });
    b.addBox({ x: 7, z, w: 8, h: 3.5, d: 0.7, mat });
    b.addBox({ x: 21, z, w: 12, h: 3.5, d: 0.7, mat });
  }

  // Salas e corredores centrais (paredes com portas largas)
  b.addBox({ x: -13, z: 0, w: 0.7, h: 3.6, d: 11, mat: wallMat });
  b.addBox({ x: 13, z: 0, w: 0.7, h: 3.6, d: 11, mat: wallMat });
  b.addBox({ x: -13, z: -9.2, w: 0.7, h: 3.6, d: 5, mat: wallMat });
  b.addBox({ x: -13, z: 9.2, w: 0.7, h: 3.6, d: 5, mat: wallMat });
  b.addBox({ x: 13, z: -9.2, w: 0.7, h: 3.6, d: 5, mat: wallMat });
  b.addBox({ x: 13, z: 9.2, w: 0.7, h: 3.6, d: 5, mat: wallMat });

  // Pilares de concreto chanfrados no salão central
  for (const px of [-6.5, 6.5]) {
    for (const pz of [-6.5, 6.5]) {
      b.addBox({ x: px, z: pz, w: 1.5, h: 7.2, d: 1.5, mat: pillarMat, bevel: 0.08 });
    }
  }

  // 2º Andar / Mezanino lateral leste + passarela central (y = 3.4m)
  const deckY = 3.4;
  b.addBox({ x: 22, y: deckY - 0.35, z: 0, w: 14, h: 0.35, d: 24, mat: upperFloorMat });
  b.addBox({ x: -22, y: deckY - 0.35, z: 0, w: 14, h: 0.35, d: 24, mat: upperFloorMat });
  // Guarda-corpo baixo com cobertura de peito no mezanino
  b.addBox({ x: 15.2, y: deckY, z: -6, w: 0.35, h: 1.05, d: 10, mat: pillarMat });
  b.addBox({ x: 15.2, y: deckY, z: 6, w: 0.35, h: 1.05, d: 10, mat: pillarMat });
  b.addBox({ x: -15.2, y: deckY, z: -6, w: 0.35, h: 1.05, d: 10, mat: pillarMat });
  b.addBox({ x: -15.2, y: deckY, z: 6, w: 0.35, h: 1.05, d: 10, mat: pillarMat });

  // Rampas/Escadas largas ligando térreo ao 2º andar
  b.addRamp({ x: 22, yBase: 0, z: -15.8, w: 5.5, d: 7.6, height: deckY, dir: '+z', mat: pillarMat });
  b.addRamp({ x: 22, yBase: 0, z: 15.8, w: 5.5, d: 7.6, height: deckY, dir: '-z', mat: pillarMat });
  b.addRamp({ x: -22, yBase: 0, z: -15.8, w: 5.5, d: 7.6, height: deckY, dir: '+z', mat: pillarMat });
  b.addRamp({ x: -22, yBase: 0, z: 15.8, w: 5.5, d: 7.6, height: deckY, dir: '-z', mat: pillarMat });

  // Caixas / divisórias de escritório no salão principal e mezaninos
  for (const [x, y, z, w, ch, d] of [
    [0, 0, 0, 3.2, 1.35, 3.2],
    [-4, 0, 2, 1.8, 1.2, 1.8],
    [4, 0, -2, 1.8, 1.2, 1.8],
    [22, deckY, 0, 2.6, 1.3, 2.6],
    [-22, deckY, 0, 2.6, 1.3, 2.6],
    [-22, 0, 4, 2.2, 1.4, 2.2],
    [22, 0, -4, 2.2, 1.4, 2.2],
  ]) {
    b.addBox({ x, y, z, w, h: ch, d, mat: crateMat, surface: 'wood' });
  }

  const bombSites = {
    A: { id: 'A', x: 0, y: 0, z: 0, radius: 3.8, label: 'SITE A (TÉRREO)' },
    B: { id: 'B', x: 22, y: deckY, z: 0, radius: 3.6, label: 'SITE B (2º ANDAR)' },
  };
  const teamBases = {
    blue: [
      { x: -6, y: 0, z: -19.5, yaw: Math.PI },
      { x: -3, y: 0, z: -19.5, yaw: Math.PI },
      { x: 0, y: 0, z: -19.5, yaw: Math.PI },
      { x: 3, y: 0, z: -19.5, yaw: Math.PI },
      { x: 6, y: 0, z: -19.5, yaw: Math.PI },
    ],
    red: [
      { x: -6, y: 0, z: 19.5, yaw: 0 },
      { x: -3, y: 0, z: 19.5, yaw: 0 },
      { x: 0, y: 0, z: 19.5, yaw: 0 },
      { x: 3, y: 0, z: 19.5, yaw: 0 },
      { x: 6, y: 0, z: 19.5, yaw: 0 },
    ],
  };
  const spawnPoints = [
    { x: -12, y: 0, z: -19, yaw: Math.PI },
    { x: 12, y: 0, z: 19, yaw: 0 },
    { x: 12, y: 0, z: -19, yaw: Math.PI },
    { x: -12, y: 0, z: 19, yaw: 0 },
    { x: 0, y: 0, z: -19.5, yaw: Math.PI },
    { x: 0, y: 0, z: 19.5, yaw: 0 },
    { x: -22, y: deckY, z: 0, yaw: -Math.PI * 0.5 },
    { x: 22, y: deckY, z: 0, yaw: Math.PI * 0.5 },
  ];
  const botWaypoints = [
    { x: 0, y: 0, z: 0 },
    { x: -8, y: 0, z: -8 }, { x: 8, y: 0, z: -8 },
    { x: -8, y: 0, z: 8 }, { x: 8, y: 0, z: 8 },
    { x: 0, y: 0, z: -11 }, { x: 0, y: 0, z: 11 },
    { x: -22, y: 0, z: 0 }, { x: 22, y: 0, z: 0 },
  ];

  return b.finalize('building', 'EDIFÍCIO / PRÉDIO', { bombSites, teamBases, spawnPoints, botWaypoints });
}
