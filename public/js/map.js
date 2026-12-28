import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { GAME_CONFIG, BOMB_SITES } from './config.js';
import { addArenaEffects, SUN_POSITION } from './visualEffects.js';
import {
  getDirtPBR,
  getConcretePBR,
  getCrateWoodPBR,
  getRustedMetalPBR,
  getRampPBR,
} from './pbrTextures.js';

// ==================== TEXTURAS PROCEDURAIS (FOSCO / QUENTE / ENSOLARADO) ====================

function createDustyGroundTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#c4a682';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 65; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 20 + Math.random() * 64;
    const grad = ctx.createRadialGradient(x, y, 2, x, y, r);
    const light = Math.random() > 0.5;
    grad.addColorStop(0, light ? 'rgba(228, 204, 170, 0.24)' : 'rgba(148, 114, 78, 0.18)');
    grad.addColorStop(1, 'rgba(196, 166, 130, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  for (let i = 0; i < 2800; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,244,225,0.16)' : 'rgba(92,68,45,0.18)';
    ctx.fillRect(x, y, 2, 2);
  }

  ctx.strokeStyle = 'rgba(102, 78, 52, 0.2)';
  ctx.lineWidth = 3;
  ctx.strokeRect(1.5, 1.5, size - 3, size - 3);
  ctx.beginPath();
  ctx.moveTo(size / 2, 0);
  ctx.lineTo(size / 2, size);
  ctx.moveTo(0, size / 2);
  ctx.lineTo(size, size / 2);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(12, 12);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createWallTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#9e8870';
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = '#ab957d';
  ctx.fillRect(8, 8, size - 16, size * 0.44);
  ctx.fillStyle = '#8b755e';
  ctx.fillRect(8, size * 0.55, size - 16, size * 0.39);

  ctx.fillStyle = '#6f5d4b';
  ctx.fillRect(0, size * 0.49, size, 10);

  const dust = ctx.createLinearGradient(0, size * 0.55, 0, size);
  dust.addColorStop(0, 'rgba(196, 166, 130, 0)');
  dust.addColorStop(1, 'rgba(196, 166, 130, 0.32)');
  ctx.fillStyle = dust;
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 650; i++) {
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,245,230,0.08)' : 'rgba(55,40,28,0.12)';
    ctx.fillRect(Math.random() * size, Math.random() * size, 2, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCrateTexture(base = '#8f7254', stripe = '#c28836') {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = '#534334';
  ctx.lineWidth = 22;
  ctx.strokeRect(11, 11, size - 22, size - 22);

  ctx.strokeStyle = 'rgba(58, 44, 32, 0.42)';
  ctx.lineWidth = 11;
  ctx.beginPath();
  ctx.moveTo(24, 24);
  ctx.lineTo(size - 24, size - 24);
  ctx.moveTo(size - 24, 24);
  ctx.lineTo(24, size - 24);
  ctx.stroke();

  ctx.fillStyle = stripe;
  ctx.fillRect(22, size / 2 - 11, size - 44, 22);

  for (let i = 0; i < 420; i++) {
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,245,230,0.08)' : 'rgba(35,25,18,0.12)';
    ctx.fillRect(Math.random() * size, Math.random() * size, 2, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createRampTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#8b7762';
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = '#6c5b4a';
  for (let y = 0; y < size; y += 26) {
    ctx.fillRect(0, y, size, 9);
  }

  ctx.fillStyle = '#c49047';
  ctx.fillRect(0, 0, 14, size);
  ctx.fillRect(size - 14, 0, 14, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Cria uma pilha de pneus gastos com textura fosca de borracha */
function createTireStack(count = 2) {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0x262422, roughness: 0.92, metalness: 0.06 });
  const sidewall = new THREE.TorusGeometry(0.36, 0.145, 8, 20);
  const bead = new THREE.TorusGeometry(0.28, 0.021, 5, 20);
  for (let i = 0; i < count; i++) {
    const tire = new THREE.Mesh(sidewall, mat);
    tire.rotation.x = Math.PI / 2;
    tire.position.set((i % 2) * 0.04, 0.145 + i * 0.25, 0);
    tire.castShadow = true;
    tire.receiveShadow = true;
    tire.userData.surface = 'concrete';
    g.add(tire);
    const rim = new THREE.Mesh(bead, mat);
    rim.rotation.x = tire.rotation.x;
    rim.position.copy(tire.position);
    rim.position.y += 0.108;
    g.add(rim);
  }
  return g;
}

function createTractor(color) {
  const group = new THREE.Group();
  group.name = 'UtilityTractor';
  const rust = getRustedMetalPBR(color);
  const paint = new THREE.MeshStandardMaterial({ ...rust, roughness: 0.83, metalness: 0.28 });
  const iron = new THREE.MeshStandardMaterial({ color: 0x363434, roughness: 0.78, metalness: 0.55 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x262520, roughness: 0.95 });
  const glass = new THREE.MeshStandardMaterial({ color: 0xd7b882, roughness: 0.38, emissive: 0x271b09 });
  const add = (geometry, material, x, y, z, rotateZ = 0) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.rotation.z = rotateZ;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };

  add(new RoundedBoxGeometry(1.13, 0.38, 2.72, 1, 0.14), iron, 0, 0.60, -0.03);
  add(new RoundedBoxGeometry(1.02, 0.64, 1.52, 2, 0.22), paint, 0, 1.07, -0.61);
  add(new RoundedBoxGeometry(0.76, 0.40, 0.06, 1, 0.025), iron, 0, 1.06, -1.38);
  add(new RoundedBoxGeometry(0.54, 0.16, 0.46, 1, 0.07), rubber, 0, 1.02, 0.57);
  add(new RoundedBoxGeometry(0.54, 0.38, 0.13, 1, 0.06), rubber, 0, 1.24, 0.76);
  add(new THREE.CylinderGeometry(0.055, 0.065, 0.72, 10), iron, 0.31, 1.48, -0.71);
  const steering = add(new THREE.TorusGeometry(0.19, 0.028, 6, 16), iron, 0, 1.40, 0.05);
  steering.rotation.x = -0.75;

  const wheelAxles = [
    { z: 0.76, radius: 0.67, width: 0.32, track: 0.75 },
    { z: -0.99, radius: 0.43, width: 0.24, track: 0.66 },
  ];
  for (const { z, radius, width, track } of wheelAxles) {
    const tire = new THREE.TorusGeometry(radius - width / 2, width / 2, 8, 20);
    const hub = new THREE.CylinderGeometry(radius * 0.60, radius * 0.60, width * 0.82, 16);
    for (const side of [-1, 1]) {
      add(tire, rubber, side * track, radius, z).rotation.y = Math.PI / 2;
      add(hub, paint, side * track, radius, z, Math.PI / 2);
    }
  }
  for (const side of [-1, 1]) {
    add(new RoundedBoxGeometry(0.31, 0.14, 0.97, 2, 0.06), paint, side * 0.68, 1.38, 0.71);
    add(new THREE.SphereGeometry(0.08, 10, 8), glass, side * 0.38, 1.20, -1.42);
    add(new THREE.CylinderGeometry(0.037, 0.037, 0.67, 8), iron, side * 0.40, 1.40, 0.91);
  }
  add(new RoundedBoxGeometry(0.94, 0.11, 0.19, 1, 0.04), iron, 0, 1.75, 0.91);
  return group;
}

/** Tufo de vegetação seca desértica (sem impacto de colisão) */
function createDryShrub(scale = 1.0) {
  const g = new THREE.Group();
  const col = Math.random() > 0.45 ? 0x877244 : 0x6f683c;
  const mat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.95, metalness: 0.0, side: THREE.DoubleSide });
  for (let i = 0; i < 6; i++) {
    const blade = new THREE.Mesh(new THREE.ConeGeometry(0.12 * scale, 0.52 * scale, 4), mat);
    const a = (i / 6) * Math.PI * 2 + Math.random() * 0.4;
    blade.position.set(Math.cos(a) * 0.1 * scale, 0.22 * scale, Math.sin(a) * 0.1 * scale);
    blade.rotation.set((Math.random() - 0.5) * 0.55, a, (Math.random() - 0.5) * 0.55);
    blade.castShadow = true;
    g.add(blade);
  }
  return g;
}

/** Poste industrial de madeira com cruzeta, isoladores e fiação sutil */
function createUtilityPole(height = 9.5, woodMat, metalMat) {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.18, height, 8), woodMat);
  pole.position.y = height / 2;
  pole.castShadow = true;
  g.add(pole);

  const arm = new THREE.Mesh(new RoundedBoxGeometry(2.6, 0.16, 0.18, 1, 0.03), woodMat);
  arm.position.y = height - 0.9;
  g.add(arm);

  for (const ix of [-1.05, 0, 1.05]) {
    const ins = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.075, 0.2, 8), metalMat);
    ins.position.set(ix, height - 0.72, 0);
    g.add(ins);
  }
  return g;
}

/**
 * Cria uma barreira de concreto chanfrada (Jersey Barrier) — muito mais realista e elegante que um cubo!
 */
function createJerseyBarrier(length, height, thickness, material, stripeMat) {
  const g = new THREE.Group();
  const shape = new THREE.Shape();
  const hw = thickness / 2;
  const tw = thickness * 0.44;
  shape.moveTo(-hw, 0);
  shape.lineTo(hw, 0);
  shape.lineTo(hw, height * 0.24);
  shape.lineTo(tw, height * 0.56);
  shape.lineTo(tw * 0.85, height);
  shape.lineTo(-tw * 0.85, height);
  shape.lineTo(-tw, height * 0.56);
  shape.lineTo(-hw, height * 0.24);
  shape.closePath();

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: length,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.04,
    bevelSegments: 2,
  });
  geom.translate(0, 0, -length / 2);

  const mesh = new THREE.Mesh(geom, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.surface = 'concrete';
  g.add(mesh);

  // Faixa fosca superior
  const cap = new THREE.Mesh(new RoundedBoxGeometry(tw * 1.85, 0.14, length * 0.96, 2, 0.03), stripeMat);
  cap.position.y = height - 0.14;
  cap.userData.surface = 'concrete';
  g.add(cap);

  return g;
}

/**
 * Cria um pilar arquitetônico chanfrado/octogonal com base escalonada e capitel arredondado.
 */
function createStylizedPillar(height, radius, mat, accentMat, baseMat) {
  const g = new THREE.Group();

  // Base chanfrada
  const base = new THREE.Mesh(new RoundedBoxGeometry(radius * 2.25, 0.55, radius * 2.25, 2, 0.08), baseMat);
  base.position.y = 0.275;
  base.castShadow = true;
  base.receiveShadow = true;
  g.add(base);

  // Coluna octogonal suave
  const col = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.98, radius * 1.05, height - 0.5, 8), mat);
  col.position.y = height / 2 + 0.1;
  col.rotation.y = Math.PI / 8;
  col.castShadow = true;
  col.receiveShadow = true;
  g.add(col);

  // Anel de destaque colorido fosco
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(radius * 1.08, radius * 1.08, 0.34, 8), accentMat);
  ring.position.y = height - 0.58;
  ring.rotation.y = Math.PI / 8;
  g.add(ring);

  // Capitel arredondado no topo
  const cap = new THREE.Mesh(new RoundedBoxGeometry(radius * 2.22, 0.36, radius * 2.22, 2, 0.08), baseMat);
  cap.position.y = height - 0.1;
  cap.castShadow = true;
  g.add(cap);

  g.traverse((c) => {
    if (c.isMesh) c.userData.surface = 'concrete';
  });
  return g;
}

/**
 * Cria um tambor metálico cilíndrico com nervuras arredondadas.
 */
function createSteelDrum(colorHex = 0x8a4b38) {
  const g = new THREE.Group();
  const hex = `#${colorHex.toString(16).padStart(6, '0')}`;
  const drumPBR = getRustedMetalPBR(hex);
  const drumMat = new THREE.MeshStandardMaterial({
    map: drumPBR.map,
    roughnessMap: drumPBR.roughnessMap,
    normalMap: drumPBR.normalMap,
    aoMap: drumPBR.aoMap,
    aoMapIntensity: 0.72,
    roughness: 0.85,
    metalness: 0.62,
  });
  const ribPBR = getRustedMetalPBR('#38322d');
  const ribMat = new THREE.MeshStandardMaterial({
    map: ribPBR.map,
    roughnessMap: ribPBR.roughnessMap,
    normalMap: ribPBR.normalMap,
    aoMap: ribPBR.aoMap,
    aoMapIntensity: 0.72,
    roughness: 0.78,
    metalness: 0.72,
  });

  const body = new THREE.Mesh(new THREE.LatheGeometry([
    new THREE.Vector2(0, 0.025), new THREE.Vector2(0.35, 0.025),
    new THREE.Vector2(0.385, 0.055), new THREE.Vector2(0.39, 0.19),
    new THREE.Vector2(0.397, 0.54), new THREE.Vector2(0.39, 0.88),
    new THREE.Vector2(0.383, 1.024), new THREE.Vector2(0.35, 1.035),
    new THREE.Vector2(0, 1.035),
  ], 20), drumMat);
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);

  for (const ry of [0.027, 0.42, 0.68, 1.053]) {
    const rib = new THREE.Mesh(new THREE.TorusGeometry(0.392, 0.027, 6, 20), ribMat);
    rib.rotation.x = Math.PI / 2;
    rib.position.y = ry;
    g.add(rib);
  }
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.064, 0.069, 0.023, 10), ribMat);
  cap.position.set(0.19, 1.045, -0.08);
  g.add(cap);

  g.traverse((c) => {
    if (c.isMesh) c.userData.surface = 'metal';
  });
  return g;
}

/**
 * Constrói a arena FPS estilizada, arredondada e chanfrada com iluminação solar quente
 * e névoa de poeira (visual Dirt Town, sem elementos rurais).
 */
export async function buildArena(scene, assetLoader) {
  const arenaGroup = new THREE.Group();
  arenaGroup.name = 'ArenaMap';

  const half = GAME_CONFIG.arenaSize / 2; // 24
  const wallH = GAME_CONFIG.wallHeight;   // 5.5

  const colliders = [];
  const ramps = [];
  const shootTargets = [];

  const dirtPBR = getDirtPBR([12, 12]);
  const wallPBR = getConcretePBR('#9e8870', [4, 1], true);
  const deckPBR = getConcretePBR('#a28e76', [2, 2], false);
  const barrierPBR = getConcretePBR('#94826e', [1, 1], true);
  const pillarPBR = getConcretePBR('#6d5c4c', [1, 2], false);
  const capPBR = getRustedMetalPBR('#4c4137');
  const crateOchrePBR = getCrateWoodPBR('#8c7356', '#c28836');
  const crateBluePBR = getCrateWoodPBR('#72797c', '#486c82');
  const crateTerraPBR = getCrateWoodPBR('#856958', '#a84e3b');
  const rampPBR = getRampPBR();

  const floorMat = new THREE.MeshStandardMaterial({
    map: dirtPBR.map,
    roughnessMap: dirtPBR.roughnessMap,
    normalMap: dirtPBR.normalMap,
    aoMap: dirtPBR.aoMap,
    aoMapIntensity: 0.72,
    roughness: 0.96,
    metalness: 0.02,
  });
  const wallMat = new THREE.MeshStandardMaterial({
    map: wallPBR.map,
    roughnessMap: wallPBR.roughnessMap,
    normalMap: wallPBR.normalMap,
    aoMap: wallPBR.aoMap,
    aoMapIntensity: 0.72,
    roughness: 0.9,
    metalness: 0.05,
  });
  const deckMat = new THREE.MeshStandardMaterial({
    map: deckPBR.map,
    roughnessMap: deckPBR.roughnessMap,
    normalMap: deckPBR.normalMap,
    aoMap: deckPBR.aoMap,
    aoMapIntensity: 0.72,
    roughness: 0.9,
    metalness: 0.04,
  });
  const barrierMat = new THREE.MeshStandardMaterial({
    map: barrierPBR.map,
    roughnessMap: barrierPBR.roughnessMap,
    normalMap: barrierPBR.normalMap,
    aoMap: barrierPBR.aoMap,
    aoMapIntensity: 0.72,
    roughness: 0.9,
    metalness: 0.05,
  });
  const capMat = new THREE.MeshStandardMaterial({
    map: capPBR.map,
    roughnessMap: capPBR.roughnessMap,
    normalMap: capPBR.normalMap,
    aoMap: capPBR.aoMap,
    aoMapIntensity: 0.72,
    roughness: 0.78,
    metalness: 0.55,
  });
  const pillarMat = new THREE.MeshStandardMaterial({
    map: pillarPBR.map,
    roughnessMap: pillarPBR.roughnessMap,
    normalMap: pillarPBR.normalMap,
    aoMap: pillarPBR.aoMap,
    aoMapIntensity: 0.72,
    roughness: 0.86,
    metalness: 0.08,
  });
  const crateOchreMat = new THREE.MeshStandardMaterial({
    map: crateOchrePBR.map,
    roughnessMap: crateOchrePBR.roughnessMap,
    normalMap: crateOchrePBR.normalMap,
    aoMap: crateOchrePBR.aoMap,
    aoMapIntensity: 0.72,
    roughness: 0.88,
    metalness: 0.06,
  });
  const crateBlueMat = new THREE.MeshStandardMaterial({
    map: crateBluePBR.map,
    roughnessMap: crateBluePBR.roughnessMap,
    normalMap: crateBluePBR.normalMap,
    aoMap: crateBluePBR.aoMap,
    aoMapIntensity: 0.72,
    roughness: 0.88,
    metalness: 0.06,
  });
  const crateTerraMat = new THREE.MeshStandardMaterial({
    map: crateTerraPBR.map,
    roughnessMap: crateTerraPBR.roughnessMap,
    normalMap: crateTerraPBR.normalMap,
    aoMap: crateTerraPBR.aoMap,
    aoMapIntensity: 0.72,
    roughness: 0.88,
    metalness: 0.06,
  });
  const rampMat = new THREE.MeshStandardMaterial({
    map: rampPBR.map,
    roughnessMap: rampPBR.roughnessMap,
    normalMap: rampPBR.normalMap,
    aoMap: rampPBR.aoMap,
    aoMapIntensity: 0.72,
    roughness: 0.9,
    metalness: 0.08,
  });
  const trimBlueMat = new THREE.MeshStandardMaterial({ color: 0x486c82, roughness: 0.82 });
  const trimTerraMat = new THREE.MeshStandardMaterial({ color: 0xa84e3b, roughness: 0.82 });
  const trimOchreMat = new THREE.MeshStandardMaterial({ color: 0xc28836, roughness: 0.82 });

  const addShootableTree = (obj, fallbackSurface = 'concrete') => {
    obj.traverse((c) => {
      if (c.isMesh) {
        if (!c.userData.surface) c.userData.surface = fallbackSurface;
        shootTargets.push(c);
      }
    });
  };

  const addRoundedBox = (w, h, d, x, yBottom, z, material, { radius = 0.08, walkable = true, surface = 'concrete' } = {}) => {
    const geom = new RoundedBoxGeometry(w, h, d, 2, Math.min(radius, Math.min(w, h, d) * 0.25));
    const mesh = new THREE.Mesh(geom, material);
    mesh.position.set(x, yBottom + h / 2, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.surface = surface;
    arenaGroup.add(mesh);
    shootTargets.push(mesh);

    colliders.push({
      minX: x - w / 2,
      maxX: x + w / 2,
      minY: yBottom,
      maxY: yBottom + h,
      minZ: z - d / 2,
      maxZ: z + d / 2,
      walkableTop: walkable,
    });
    return mesh;
  };

  const addCrate = async (w, h, d, x, yBottom, z, material) => {
    const { object, isExternal } = await assetLoader.loadModel('crate', () => {
      const crate = new THREE.Group();
      const body = new THREE.Mesh(new RoundedBoxGeometry(w - 0.08, h, d - 0.08, 2, 0.095), material);
      body.castShadow = body.receiveShadow = true;
      crate.add(body);
      const collar = new RoundedBoxGeometry(w, 0.13, d, 1, 0.047);
      for (const side of [-1, 1]) {
        const frame = new THREE.Mesh(collar, material);
        frame.position.y = side * (h / 2 - 0.065);
        frame.receiveShadow = true;
        crate.add(frame);
      }
      return crate;
    });

    if (isExternal) {
      const box = new THREE.Box3().setFromObject(object);
      const size = new THREE.Vector3();
      box.getSize(size);
      if (size.x > 0 && size.y > 0 && size.z > 0) {
        object.scale.set(
          (object.scale.x * w) / size.x,
          (object.scale.y * h) / size.y,
          (object.scale.z * d) / size.z
        );
      }
    }
    object.position.set(x, yBottom + h / 2, z);
    arenaGroup.add(object);
    addShootableTree(object, 'wood');

    colliders.push({
      minX: x - w / 2,
      maxX: x + w / 2,
      minY: yBottom,
      maxY: yBottom + h,
      minZ: z - d / 2,
      maxZ: z + d / 2,
      walkableTop: true,
    });
  };

  const addRamp = (cx, cz, width, length, lowY, highY, dir) => {
    const shape = new THREE.Shape();
    shape.moveTo(0, lowY);
    shape.lineTo(length, lowY);
    shape.lineTo(length, highY);
    shape.closePath();

    const geom = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false });
    geom.translate(-length / 2, 0, -width / 2);

    const mesh = new THREE.Mesh(geom, rampMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.surface = 'concrete';

    let minX, maxX, minZ, maxZ;
    if (dir === '+x') {
      mesh.rotation.y = 0;
      minX = cx - length / 2;
      maxX = cx + length / 2;
      minZ = cz - width / 2;
      maxZ = cz + width / 2;
    } else if (dir === '-x') {
      mesh.rotation.y = Math.PI;
      minX = cx - length / 2;
      maxX = cx + length / 2;
      minZ = cz - width / 2;
      maxZ = cz + width / 2;
    } else if (dir === '-z') {
      mesh.rotation.y = Math.PI / 2;
      minX = cx - width / 2;
      maxX = cx + width / 2;
      minZ = cz - length / 2;
      maxZ = cz + length / 2;
    } else {
      mesh.rotation.y = -Math.PI / 2;
      minX = cx - width / 2;
      maxX = cx + width / 2;
      minZ = cz - length / 2;
      maxZ = cz + length / 2;
    }

    mesh.position.set(cx, 0, cz);
    arenaGroup.add(mesh);
    shootTargets.push(mesh);
    ramps.push({ minX, maxX, minZ, maxZ, dir, lowY, highY });
  };

  const addTrim = (w, d, x, y, z, mat) => {
    const m = new THREE.Mesh(new RoundedBoxGeometry(w, 0.24, d, 2, 0.04), mat);
    m.position.set(x, y, z);
    m.receiveShadow = true;
    arenaGroup.add(m);
  };

  // --- CHÃO ARENOSO/CONCRETO FOSCO ---
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(GAME_CONFIG.arenaSize, GAME_CONFIG.arenaSize),
    floorMat
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  floor.userData.surface = 'dirt';
  arenaGroup.add(floor);
  shootTargets.push(floor);

  const centerRing = new THREE.Mesh(
    new THREE.RingGeometry(8.2, 8.65, 64),
    new THREE.MeshBasicMaterial({ color: 0x6f5a44, side: THREE.DoubleSide })
  );
  centerRing.rotation.x = -Math.PI / 2;
  centerRing.position.y = 0.015;
  arenaGroup.add(centerRing);

  const northMark = new THREE.Mesh(
    new THREE.PlaneGeometry(16, 0.45),
    new THREE.MeshBasicMaterial({ color: 0x486c82 })
  );
  northMark.rotation.x = -Math.PI / 2;
  northMark.position.set(0, 0.018, -16.5);
  arenaGroup.add(northMark);

  const southMark = new THREE.Mesh(
    new THREE.PlaneGeometry(16, 0.45),
    new THREE.MeshBasicMaterial({ color: 0xa84e3b })
  );
  southMark.rotation.x = -Math.PI / 2;
  southMark.position.set(0, 0.018, 16.5);
  arenaGroup.add(southMark);

  const outerPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(220, 220),
    new THREE.MeshStandardMaterial({ color: 0xb99a74, roughness: 0.98, metalness: 0 })
  );
  outerPlane.rotation.x = -Math.PI / 2;
  outerPlane.position.y = -0.05;
  arenaGroup.add(outerPlane);

  // --- PAREDES DO PERÍMETRO ---
  const wallThick = 1.4;
  addRoundedBox(GAME_CONFIG.arenaSize + wallThick * 2, wallH, wallThick, 0, 0, -half - wallThick / 2, wallMat, {
    walkable: false,
  });
  addRoundedBox(GAME_CONFIG.arenaSize + wallThick * 2, wallH, wallThick, 0, 0, half + wallThick / 2, wallMat, {
    walkable: false,
  });
  addRoundedBox(wallThick, wallH, GAME_CONFIG.arenaSize, -half - wallThick / 2, 0, 0, wallMat, {
    walkable: false,
  });
  addRoundedBox(wallThick, wallH, GAME_CONFIG.arenaSize, half + wallThick / 2, 0, 0, wallMat, {
    walkable: false,
  });

  addTrim(GAME_CONFIG.arenaSize, 0.2, 0, wallH - 0.55, -half + 0.06, trimBlueMat);
  addTrim(GAME_CONFIG.arenaSize, 0.2, 0, wallH - 0.55, half - 0.06, trimTerraMat);
  addTrim(0.2, GAME_CONFIG.arenaSize, -half + 0.06, wallH - 0.55, 0, trimOchreMat);
  addTrim(0.2, GAME_CONFIG.arenaSize, half - 0.06, wallH - 0.55, 0, trimOchreMat);

  addTrim(GAME_CONFIG.arenaSize + 2.8, 1.55, 0, wallH + 0.1, -half - wallThick / 2, capMat);
  addTrim(GAME_CONFIG.arenaSize + 2.8, 1.55, 0, wallH + 0.1, half + wallThick / 2, capMat);
  addTrim(1.55, GAME_CONFIG.arenaSize + 2.8, -half - wallThick / 2, wallH + 0.1, 0, capMat);
  addTrim(1.55, GAME_CONFIG.arenaSize + 2.8, half + wallThick / 2, wallH + 0.1, 0, capMat);

  // Silhuetas arquitetônicas arredondadas ao fundo
  const bgBlockMat = new THREE.MeshStandardMaterial({ color: 0x9c866d, roughness: 0.94 });
  for (const [bx, bz, bw, bh, bd] of [
    [-40, -34, 14, 12, 12],
    [42, -32, 16, 10, 14],
    [-44, 28, 12, 9, 16],
    [40, 34, 15, 13, 12],
    [0, -44, 22, 9, 10],
    [0, 46, 18, 8, 10],
  ]) {
    const b = new THREE.Mesh(new RoundedBoxGeometry(bw, bh, bd, 2, 0.6), bgBlockMat);
    b.position.set(bx, bh / 2, bz);
    arenaGroup.add(b);
  }

  // --- PLATAFORMA CENTRAL CHANFRADA + 4 RAMPAS + BALIZADORES CILÍNDRICOS ---
  const deckSize = 8;
  const deckHeight = 1.8;
  const rampLen = 4.6;
  const rampWidth = 3.2;

  addRoundedBox(deckSize, deckHeight, deckSize, 0, 0, 0, deckMat, { radius: 0.14 });
  addTrim(deckSize + 0.12, 0.18, 0, deckHeight - 0.1, -deckSize / 2, trimOchreMat);
  addTrim(deckSize + 0.12, 0.18, 0, deckHeight - 0.1, deckSize / 2, trimOchreMat);
  addTrim(0.18, deckSize + 0.12, -deckSize / 2, deckHeight - 0.1, 0, trimOchreMat);
  addTrim(0.18, deckSize + 0.12, deckSize / 2, deckHeight - 0.1, 0, trimOchreMat);

  // Balizadores cilíndricos arredondados nos cantos da plataforma
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const bollard = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.72, 12), capMat);
      bollard.position.set(sx * 3.65, deckHeight + 0.36, sz * 3.65);
      bollard.castShadow = true;
      bollard.userData.surface = 'metal';
      arenaGroup.add(bollard);
      shootTargets.push(bollard);

      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 8), trimOchreMat);
      cap.position.set(sx * 3.65, deckHeight + 0.72, sz * 3.65);
      arenaGroup.add(cap);
    }
  }

  addRamp(0, -deckSize / 2 - rampLen / 2, rampWidth, rampLen, 0, deckHeight, '+z');
  addRamp(0, deckSize / 2 + rampLen / 2, rampWidth, rampLen, 0, deckHeight, '-z');
  addRamp(-deckSize / 2 - rampLen / 2, 0, rampWidth, rampLen, 0, deckHeight, '+x');
  addRamp(deckSize / 2 + rampLen / 2, 0, rampWidth, rampLen, 0, deckHeight, '-x');

  await addCrate(1.25, 1.0, 1.25, -2.5, deckHeight, -2.5, crateOchreMat);
  await addCrate(1.25, 1.0, 1.25, 2.5, deckHeight, 2.5, crateOchreMat);

  // --- 4 PILARES OCTOGONAIS ARQUITETÔNICOS ---
  const pillarCoords = [
    [-12, -12, trimBlueMat],
    [12, -12, trimBlueMat],
    [-12, 12, trimTerraMat],
    [12, 12, trimTerraMat],
  ];
  for (const [px, pz, accentMat] of pillarCoords) {
    const { object } = await assetLoader.loadModel('pillar', () =>
      createStylizedPillar(4.6, 1.18, pillarMat, accentMat, capMat)
    );
    object.position.set(px, 0, pz);
    arenaGroup.add(object);
    addShootableTree(object, 'concrete');

    colliders.push({
      minX: px - 1.2,
      maxX: px + 1.2,
      minY: 0,
      maxY: 4.6,
      minZ: pz - 1.2,
      maxZ: pz + 1.2,
      walkableTop: false,
    });
  }

  // --- BARREIRAS TÁTICAS JERSEY CHANFRADAS (ótimas para Q/E Lean!) ---
  const addBarrier = (x, z, length, height, thickness, rotY, stripeMat) => {
    const b = createJerseyBarrier(length, height, thickness, barrierMat, stripeMat);
    b.position.set(x, 0, z);
    b.rotation.y = rotY;
    arenaGroup.add(b);
    addShootableTree(b, 'concrete');

    const rotated = Math.abs(Math.sin(rotY)) > 0.7;
    const bw = rotated ? length : thickness;
    const bd = rotated ? thickness : length;
    colliders.push({
      minX: x - bw / 2,
      maxX: x + bw / 2,
      minY: 0,
      maxY: height,
      minZ: z - bd / 2,
      maxZ: z + bd / 2,
      walkableTop: true,
    });
  };

  addBarrier(-16.5, 0, 5.2, 2.0, 1.05, 0, trimOchreMat);
  addBarrier(16.5, 0, 5.2, 2.0, 1.05, 0, trimOchreMat);
  addBarrier(0, -15.2, 5.6, 1.85, 1.05, Math.PI / 2, trimBlueMat);
  addBarrier(0, 15.2, 5.6, 1.85, 1.05, Math.PI / 2, trimTerraMat);

  // --- CAIXAS DE COBERTURA ARREDONDADAS ---
  const crateSpecs = [
    [-8.5, -14.5, 2.0, 1.6, 2.0, crateBlueMat],
    [8.5, -14.5, 2.0, 1.6, 2.0, crateBlueMat],
    [-8.5, 14.5, 2.0, 1.6, 2.0, crateTerraMat],
    [8.5, 14.5, 2.0, 1.6, 2.0, crateTerraMat],

    [-14.5, -6.5, 1.8, 1.4, 1.8, crateOchreMat],
    [14.5, -6.5, 1.8, 1.4, 1.8, crateOchreMat],
    [-14.5, 6.5, 1.8, 1.4, 1.8, crateOchreMat],
    [14.5, 6.5, 1.8, 1.4, 1.8, crateOchreMat],

    [-9.2, -12, 1.6, 1.15, 1.6, crateOchreMat],
    [9.2, -12, 1.6, 1.15, 1.6, crateOchreMat],
    [-9.2, 12, 1.6, 1.15, 1.6, crateOchreMat],
    [9.2, 12, 1.6, 1.15, 1.6, crateOchreMat],

    [-6.8, -6.8, 1.6, 1.35, 1.6, crateBlueMat],
    [6.8, -6.8, 1.6, 1.35, 1.6, crateBlueMat],
    [-6.8, 6.8, 1.6, 1.35, 1.6, crateTerraMat],
    [6.8, 6.8, 1.6, 1.35, 1.6, crateTerraMat],
  ];
  for (const [cx, cz, cw, ch, cd, mat] of crateSpecs) {
    await addCrate(cw, ch, cd, cx, 0, cz, mat);
  }

  for (const [x, z, yaw, color] of [
    [-19.2, 8.0, 0, '#918444'],
    [19.2, -8.0, Math.PI, '#697847'],
  ]) {
    const tractor = createTractor(color);
    tractor.position.set(x, 0, z);
    tractor.rotation.y = yaw;
    arenaGroup.add(tractor);
    addShootableTree(tractor, 'metal');
    colliders.push({ minX: x - 0.91, maxX: x + 0.91, minY: 0, maxY: 1.81,
      minZ: z - 1.48, maxZ: z + 1.48, walkableTop: false });
  }

  // --- TAMBORES METÁLICOS CILÍNDRICOS (silhuetas curvas) ---
  for (const [dx, dz, col] of [
    [-5.3, -6.8, 0x486c82],
    [5.3, -6.8, 0x486c82],
    [-5.3, 6.8, 0xa84e3b],
    [5.3, 6.8, 0xa84e3b],
    [-16.2, -4.2, 0xc28836],
    [16.2, 4.2, 0xc28836],
  ]) {
    const drum = createSteelDrum(col);
    drum.position.set(dx, 0, dz);
    arenaGroup.add(drum);
    addShootableTree(drum, 'metal');
    colliders.push({
      minX: dx - 0.42,
      maxX: dx + 0.42,
      minY: 0,
      maxY: 1.08,
      minZ: dz - 0.42,
      maxZ: dz + 0.42,
      walkableTop: true,
    });
  }

  // --- DETALHES DE CENÁRIO (DIRT TOWN: rodapés, pneus, arbustos secos, pedras, toldos e postes) ---
  const awningPBR = getRustedMetalPBR('#6d4d3a');
  const awningMat = new THREE.MeshStandardMaterial({
    map: awningPBR.map,
    roughnessMap: awningPBR.roughnessMap,
    normalMap: awningPBR.normalMap,
    aoMap: awningPBR.aoMap,
    aoMapIntensity: 0.72,
    roughness: 0.86,
    metalness: 0.48,
  });
  const poleWoodMat = new THREE.MeshStandardMaterial({
    map: crateOchrePBR.map,
    roughnessMap: crateOchrePBR.roughnessMap,
    normalMap: crateOchrePBR.normalMap,
    aoMap: crateOchrePBR.aoMap,
    aoMapIntensity: 0.72,
    color: 0x6f553c,
    roughness: 0.92,
    metalness: 0.02,
  });

  // Rodapés contínuos ao pé dos muros perimetrais (aterra o muro no chão de terra!)
  for (const [bw, bd, bx, bz] of [
    [GAME_CONFIG.arenaSize, 0.42, 0, -half + 0.16],
    [GAME_CONFIG.arenaSize, 0.42, 0, half - 0.16],
    [0.42, GAME_CONFIG.arenaSize, -half + 0.16, 0],
    [0.42, GAME_CONFIG.arenaSize, half - 0.16, 0],
  ]) {
    const base = new THREE.Mesh(new RoundedBoxGeometry(bw, 0.34, bd, 1, 0.04), barrierMat);
    base.position.set(bx, 0.17, bz);
    base.receiveShadow = true;
    arenaGroup.add(base);
  }

  // Toldos metálicos corrugados nos muros laterais para quebrar retas grandes
  for (const [ax, az, rotY, len] of [
    [-half + 1.05, -9, Math.PI / 2, 7.2],
    [-half + 1.05, 9, Math.PI / 2, 7.2],
    [half - 1.05, -9, -Math.PI / 2, 7.2],
    [half - 1.05, 9, -Math.PI / 2, 7.2],
  ]) {
    const awning = new THREE.Mesh(new RoundedBoxGeometry(len, 0.1, 2.0, 1, 0.02), awningMat);
    awning.position.set(ax, 3.65, az);
    awning.rotation.set(0.24, rotY, 0);
    awning.castShadow = true;
    awning.receiveShadow = true;
    arenaGroup.add(awning);
  }

  // Pilhas de pneus encostadas em muros e cantos
  for (const [tx, tz, cnt] of [
    [-22.6, -15.5, 3],
    [22.6, -15.5, 2],
    [-22.6, 15.5, 2],
    [22.6, 15.5, 3],
    [-11.8, -22.5, 2],
    [11.8, 22.5, 2],
  ]) {
    const ts = createTireStack(cnt);
    ts.position.set(tx, 0, tz);
    arenaGroup.add(ts);
  }

  // Arbustos secos desérticos próximos às paredes, pilares e caixas
  for (const [sx, sz, sc] of [
    [-22.2, -19.5, 1.15], [22.1, -19.2, 0.95], [-22.3, 19.3, 1.0], [22.2, 19.6, 1.2],
    [-17.2, -22.4, 0.9], [17.4, -22.2, 1.1], [-17.4, 22.3, 1.05], [17.2, 22.4, 0.95],
    [-22.6, -2.5, 0.85], [22.5, 2.5, 0.9], [-12.6, -14.2, 0.72], [12.8, 14.3, 0.78],
  ]) {
    const shrub = createDryShrub(sc);
    shrub.position.set(sx, 0, sz);
    arenaGroup.add(shrub);
  }

  // Pedras e detritos soltos no solo (quebra o chão liso sem atrapalhar movimentação)
  const rockMat = new THREE.MeshStandardMaterial({
    map: barrierPBR.map,
    roughnessMap: barrierPBR.roughnessMap,
    normalMap: barrierPBR.normalMap,
    aoMap: barrierPBR.aoMap,
    aoMapIntensity: 0.72,
    roughness: 0.96,
    metalness: 0.02,
  });
  for (let i = 0; i < 28; i++) {
    const rx = ((i * 73) % 44) - 22;
    const rz = ((i * 131) % 44) - 22;
    const rSize = 0.08 + (i % 4) * 0.055;
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(rSize, 0), rockMat);
    rock.scale.set(1.2, 0.58, 0.95);
    rock.position.set(rx, rSize * 0.35, rz);
    rock.rotation.set(i * 0.4, i * 1.1, 0);
    rock.castShadow = true;
    rock.receiveShadow = true;
    arenaGroup.add(rock);
  }

  // Postes industriais externos ao muro com cabos suspensos para silhueta e profundidade!
  const poleCoords = [
    [-26.5, -18], [-26.5, 18], [26.5, -18], [26.5, 18],
    [-16, -26.5], [16, -26.5], [-16, 26.5], [16, 26.5],
  ];
  for (const [px, pz] of poleCoords) {
    const pole = createUtilityPole(9.8, poleWoodMat, capMat);
    pole.position.set(px, 0, pz);
    if (Math.abs(px) > Math.abs(pz)) pole.rotation.y = Math.PI / 2;
    arenaGroup.add(pole);
  }
  const wireMat = new THREE.LineBasicMaterial({ color: 0x3b3530, transparent: true, opacity: 0.72 });
  for (const [p1, p2] of [
    [[-26.5, 9.0, -18], [-26.5, 9.0, 18]],
    [[26.5, 9.0, -18], [26.5, 9.0, 18]],
    [[-16, 9.0, -26.5], [16, 9.0, -26.5]],
    [[-16, 9.0, 26.5], [16, 9.0, 26.5]],
  ]) {
    const pts = [];
    for (let k = 0; k <= 12; k++) {
      const t = k / 12;
      const sag = Math.sin(t * Math.PI) * 1.15;
      pts.push(new THREE.Vector3(
        p1[0] + (p2[0] - p1[0]) * t,
        p1[1] - sag,
        p1[2] + (p2[2] - p1[2]) * t
      ));
    }
    arenaGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), wireMat));
  }

  // --- MARCADORES DE BOMB SITE A / B & BOMBA 3D (visíveis apenas no Modo Bomba) ---
  const bombGroup = new THREE.Group();
  bombGroup.visible = false;

  const createSiteLabelSprite = (letter, colorHex) => {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d');
    ctx.fillStyle = 'rgba(28, 23, 18, 0.85)';
    ctx.beginPath();
    ctx.arc(64, 64, 52, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 8;
    ctx.strokeStyle = colorHex;
    ctx.stroke();
    ctx.font = 'bold 68px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f7efe2';
    ctx.fillText(letter, 64, 68);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true }));
    s.scale.set(1.5, 1.5, 1);
    return s;
  };

  for (const [key, site] of Object.entries(BOMB_SITES)) {
    const col = key === 'A' ? 0xd1943e : 0xc74a42;
    const hex = key === 'A' ? '#d1943e' : '#c74a42';
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(site.radius - 0.25, site.radius, 48),
      new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(site.x, 0.03, site.z);
    bombGroup.add(ring);

    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(site.radius - 0.25, 48),
      new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide, transparent: true, opacity: 0.14 })
    );
    disc.rotation.x = -Math.PI / 2;
    disc.position.set(site.x, 0.022, site.z);
    bombGroup.add(disc);

    const sprite = createSiteLabelSprite(key, hex);
    sprite.position.set(site.x, 3.2, site.z);
    bombGroup.add(sprite);
  }
  arenaGroup.add(bombGroup);

  // Modelo 3D arredondado do dispositivo explosivo (C4)
  const bombProp = new THREE.Group();
  const c4Body = new THREE.Mesh(
    new RoundedBoxGeometry(0.46, 0.14, 0.34, 2, 0.03),
    new THREE.MeshStandardMaterial({ color: 0x3b3530, roughness: 0.72, metalness: 0.35 })
  );
  c4Body.position.y = 0.07;
  c4Body.castShadow = true;
  bombProp.add(c4Body);
  const c4LedMat = new THREE.MeshBasicMaterial({ color: 0xff3b30 });
  const c4Led = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), c4LedMat);
  c4Led.position.set(0.11, 0.16, 0);
  bombProp.add(c4Led);
  const c4Light = new THREE.PointLight(0xff3b30, 0, 5);
  c4Light.position.set(0, 0.4, 0);
  bombProp.add(c4Light);
  bombProp.visible = false;
  arenaGroup.add(bombProp);

  // --- ILUMINAÇÃO QUENTE ENSOLARADA COM ALTO CONTRASTE SOL × SOMBRA ---
  const hemiLight = new THREE.HemisphereLight(0xdcebff, 0x7b5635, 0.62);
  hemiLight.position.set(0, 36, 0);
  arenaGroup.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xffe1ad, 2.45);
  sunLight.position.copy(SUN_POSITION);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(1024, 1024);
  sunLight.shadow.camera.near = 6;
  sunLight.shadow.camera.far = 76;
  const s = 26;
  sunLight.shadow.camera.left = -s;
  sunLight.shadow.camera.right = s;
  sunLight.shadow.camera.top = s;
  sunLight.shadow.camera.bottom = -s;
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.normalBias = 0.035;
  sunLight.shadow.radius = 1.4;
  arenaGroup.add(sunLight);

  const skyFill = new THREE.DirectionalLight(0x9fc0de, 0.36);
  skyFill.position.set(-24, 16, -20);
  arenaGroup.add(skyFill);

  scene.fog = new THREE.FogExp2(0xdab88e, 0.012);

  const dustClock = addArenaEffects(arenaGroup);
  scene.add(arenaGroup);

  function getFloorHeight(x, z, feetY) {
    let highest = 0;
    const stepAllowance = GAME_CONFIG.player.stepHeight + 0.15;

    for (const r of ramps) {
      if (x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ) {
        let t = 0;
        if (r.dir === '+x') t = (x - r.minX) / (r.maxX - r.minX);
        else if (r.dir === '-x') t = (r.maxX - x) / (r.maxX - r.minX);
        else if (r.dir === '+z') t = (z - r.minZ) / (r.maxZ - r.minZ);
        else if (r.dir === '-z') t = (r.maxZ - z) / (r.maxZ - r.minZ);

        t = Math.max(0, Math.min(1, t));
        const rampY = r.lowY + t * (r.highY - r.lowY);
        if (rampY <= feetY + stepAllowance && rampY > highest) {
          highest = rampY;
        }
      }
    }

    for (const c of colliders) {
      if (!c.walkableTop) continue;
      if (x >= c.minX && x <= c.maxX && z >= c.minZ && z <= c.maxZ) {
        if (c.maxY <= feetY + 0.25 && c.maxY > highest) {
          highest = c.maxY;
        }
      }
    }

    return highest;
  }

  function resolveHorizontalCollision(pos, radius, feetY) {
    const stepTol = GAME_CONFIG.player.stepHeight;
    const maxPlayerY = feetY + GAME_CONFIG.player.height;

    for (const c of colliders) {
      if (c.maxY <= feetY + (c.walkableTop ? stepTol * 0.65 : 0.1)) continue;
      if (c.minY >= maxPlayerY) continue;

      const closestX = Math.max(c.minX, Math.min(pos.x, c.maxX));
      const closestZ = Math.max(c.minZ, Math.min(pos.z, c.maxZ));

      const dx = pos.x - closestX;
      const dz = pos.z - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq < radius * radius) {
        const dist = Math.sqrt(distSq);
        if (dist > 0.0001) {
          const overlap = radius - dist;
          pos.x += (dx / dist) * overlap;
          pos.z += (dz / dist) * overlap;
        } else {
          const left = pos.x - c.minX;
          const right = c.maxX - pos.x;
          const front = pos.z - c.minZ;
          const back = c.maxZ - pos.z;
          const minEdge = Math.min(left, right, front, back);
          if (minEdge === left) pos.x = c.minX - radius;
          else if (minEdge === right) pos.x = c.maxX + radius;
          else if (minEdge === front) pos.z = c.minZ - radius;
          else pos.z = c.maxZ + radius;
        }
      }
    }

    const bound = half - radius;
    pos.x = Math.max(-bound, Math.min(bound, pos.x));
    pos.z = Math.max(-bound, Math.min(bound, pos.z));
  }

  return {
    group: arenaGroup,
    sunLight,
    dustClock,
    colliders,
    ramps,
    shootTargets,
    getFloorHeight,
    resolveHorizontalCollision,
    setBombSitesVisible(visible) {
      bombGroup.visible = Boolean(visible);
    },
    setBombProp(visible, pos = null, blinkOn = false) {
      bombProp.visible = Boolean(visible);
      if (pos) bombProp.position.set(pos.x, pos.y || 0, pos.z);
      c4LedMat.color.setHex(blinkOn ? 0xff3b30 : 0x451210);
      c4Light.intensity = visible && blinkOn ? 6 : 0;
    },
  };
}
