import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { WEAPON_SKINS } from './weaponsData.js';
import { getGunmetalPBR, getGripPBR } from './pbrTextures.js';

function getSkinMats(skinId = 'matte_black') {
  const skin = WEAPON_SKINS[skinId] || WEAPON_SKINS.matte_black;
  const gunPBR = getGunmetalPBR();
  const gripPBR = getGripPBR();

  return {
    primary: new THREE.MeshStandardMaterial({
      color: skin.primary,
      roughnessMap: gunPBR.roughnessMap,
      bumpMap: gunPBR.bumpMap,
      bumpScale: 0.004,
      roughness: Math.max(0.32, skin.roughness * 0.92),
      metalness: Math.max(0.35, skin.metalness),
    }),
    secondary: new THREE.MeshStandardMaterial({
      color: skin.secondary,
      roughnessMap: gripPBR.roughnessMap,
      bumpMap: gripPBR.bumpMap,
      bumpScale: 0.0055,
      roughness: Math.min(0.92, skin.roughness + 0.1),
      metalness: Math.max(0.1, skin.metalness * 0.65),
    }),
    accent: new THREE.MeshStandardMaterial({
      color: skin.accent,
      roughnessMap: gripPBR.roughnessMap,
      bumpMap: gripPBR.bumpMap,
      bumpScale: 0.005,
      roughness: 0.84,
      metalness: 0.24,
    }),
    metal: new THREE.MeshStandardMaterial({
      color: 0x8d8880,
      roughnessMap: gunPBR.roughnessMap,
      bumpMap: gunPBR.bumpMap,
      bumpScale: 0.003,
      roughness: 0.34,
      metalness: 0.9,
    }),
    darkMetal: new THREE.MeshStandardMaterial({
      color: 0x262422,
      roughnessMap: gunPBR.roughnessMap,
      bumpMap: gunPBR.bumpMap,
      bumpScale: 0.003,
      roughness: 0.42,
      metalness: 0.82,
    }),
    wood: new THREE.MeshStandardMaterial({
      color: skinId === 'matte_black' ? 0x734424 : skin.secondary,
      roughnessMap: gripPBR.roughnessMap,
      bumpMap: gripPBR.bumpMap,
      bumpScale: 0.006,
      roughness: 0.86,
      metalness: 0.04,
    }),
    brass: new THREE.MeshStandardMaterial({
      color: 0xcfa04c,
      roughness: 0.34,
      metalness: 0.88,
    }),
    shellRed: new THREE.MeshStandardMaterial({
      color: 0xa63128,
      roughness: 0.56,
      metalness: 0.12,
    }),
    glass: new THREE.MeshStandardMaterial({
      color: 0x7bd3c8,
      roughness: 0.08,
      metalness: 0.2,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
    sight: new THREE.MeshBasicMaterial({ color: 0x7ef7b2 }),
  };
}

function attachMuzzleFlash(group, pos, scale = 1.0) {
  const anchor = new THREE.Object3D();
  anchor.position.copy(pos);
  group.add(anchor);

  const flashGroup = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({
    color: 0xffd166,
    transparent: true,
    opacity: 0.94,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const s = 0.22 * scale;
  const p1 = new THREE.Mesh(new THREE.PlaneGeometry(s, s), mat);
  const p2 = new THREE.Mesh(new THREE.PlaneGeometry(s, s), mat);
  p2.rotation.z = Math.PI / 4;
  const core = new THREE.Mesh(
    new THREE.SphereGeometry(0.062 * scale, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0xffffff })
  );
  flashGroup.add(p1, p2, core);
  flashGroup.position.copy(pos);
  flashGroup.visible = false;
  group.add(flashGroup);

  group.userData.muzzleAnchor = anchor;
  group.userData.muzzleFlash = flashGroup;
  // PointLight removido: 10 luzes dinâmicas multiplicavam o custo do shader PBR em toda a cena
  group.userData.muzzleLight = null;
}

/**
 * Constrói qualquer arma do arsenal (1ª e 3ª pessoa) com silhueta detalhada
 * (trilhos Picatinny, janelas de mira, ranhuras, parafusos, cartuchos e texturas PBR).
 */
const GRIP_CENTERS = {
  rifle: [0, -0.058, 0.032],
  ak: [0, -0.058, 0.040],
  smg: [0, -0.054, 0.030],
  shotgun: [0, -0.060, 0.035],
  sniper: [0, -0.060, 0.045],
  pistol: [0, -0.072, 0.048],
  knife: [0, 0, 0.065],
};

const SUPPORT_CENTERS = {
  rifle: [-0.022, -0.036, -0.29],
  ak: [-0.022, -0.036, -0.30],
  smg: [-0.022, -0.045, -0.22],
  shotgun: [-0.022, -0.036, -0.30],
  sniper: [-0.022, -0.040, -0.34],
  pistol: [-0.034, -0.064, 0.068],
};

const MUZZLE_RADII = {
  rifle: [0.0175, 0.008],
  ak: [0.016, 0.0085],
  smg: [0.015, 0.0065],
  shotgun: [0.020, 0.012],
  sniper: [0.019, 0.009],
  pistol: [0.013, 0.007],
};

const weaponTemplates = new Map();

export async function preloadWeapons(loader) {
  await Promise.all(Object.keys(SUPPORT_CENTERS).map(async (id) => {
    const result = await loader.loadModel(id, () => null);
    if (result.isExternal && result.object.children[0]?.userData.muzzle) {
      weaponTemplates.set(id, result.object);
    } else {
      weaponTemplates.delete(id);
    }
  }));
}

function importedWeapon(id, skin, thirdPerson) {
  const root = new THREE.Group();
  const body = weaponTemplates.get(id).clone(true);
  const grip = new THREE.Vector3(...GRIP_CENTERS[id]);
  body.position.copy(grip);
  root.add(body);
  const panels = [];
  body.traverse((part) => {
    if (!part.isMesh) return;
    part.geometry = part.geometry.clone();
    part.material = part.material.clone();
    part.castShadow = thirdPerson;
    if (!part.material.map && part.material.color.getHSL({}).s < 0.25) panels.push(part);
  });
  const muzzle = new THREE.Vector3(...body.children[0].userData.muzzle).add(grip);
  attachMuzzleFlash(root, muzzle, id === 'shotgun' ? 1.6 : 1);
  const bounds = new THREE.Box3().setFromObject(body);
  root.userData = {
    ...root.userData, weaponId: id, imported: true, gripCenter: grip,
    supportCenter: new THREE.Vector3(...SUPPORT_CENTERS[id]),
    sightHeight: bounds.max.y + 0.004, skinPrimaryMeshes: panels,
  };
  applyWeaponSkin(root, skin);
  return root;
}

export function buildWeaponModel(weaponId, skinId = 'matte_black', thirdPerson = false) {
  if (weaponTemplates.has(weaponId)) return importedWeapon(weaponId, skinId, thirdPerson);
  const m = getSkinMats(skinId);
  const root = new THREE.Group();
  root.name = `Weapon_${weaponId}`;

  const skinPrimaryMeshes = [];
  const skinSecondaryMeshes = [];
  const regP = (mesh) => {
    mesh.castShadow = thirdPerson;
    skinPrimaryMeshes.push(mesh);
    root.add(mesh);
    return mesh;
  };
  const regS = (mesh) => {
    mesh.castShadow = thirdPerson;
    skinSecondaryMeshes.push(mesh);
    root.add(mesh);
    return mesh;
  };
  const add = (mesh) => {
    mesh.castShadow = thirdPerson;
    root.add(mesh);
    return mesh;
  };
  const place = (mesh, pos = null, rot = null) => {
    if (pos) mesh.position.set(pos[0], pos[1], pos[2]);
    if (rot) mesh.rotation.set(rot[0], rot[1], rot[2]);
    return mesh;
  };

  // Helper: trilho Picatinny superior (apenas detalha bem em 1ª pessoa!)
  const addTopRail = (zStart, zEnd, y, width = 0.032, step = 0.022) => {
    const len = Math.abs(zEnd - zStart);
    const zMid = (zStart + zEnd) * 0.5;
    add(place(new THREE.Mesh(new RoundedBoxGeometry(width, 0.008, len, 1, 0.002), m.darkMetal), [0, y, zMid]));
    if (!thirdPerson) {
      for (let z = Math.min(zStart, zEnd) + 0.01; z < Math.max(zStart, zEnd) - 0.008; z += step) {
        add(place(new THREE.Mesh(new RoundedBoxGeometry(width + 0.004, 0.006, 0.01, 1, 0.001), m.metal), [0, y + 0.006, z]));
      }
    }
  };

  // Helper: mira holo/red-dot aberta com vidro translúcido e ponto verde
  const addHoloOptic = (y, z) => {
    add(place(new THREE.Mesh(new RoundedBoxGeometry(0.044, 0.012, 0.072, 2, 0.003), m.darkMetal), [0, y, z]));
    for (const sx of [-1, 1]) {
      add(place(new THREE.Mesh(new RoundedBoxGeometry(0.006, 0.036, 0.056, 1, 0.002), m.darkMetal), [sx * 0.019, y + 0.02, z - 0.004]));
    }
    add(place(new THREE.Mesh(new RoundedBoxGeometry(0.044, 0.006, 0.056, 1, 0.002), m.darkMetal), [0, y + 0.038, z - 0.004]));
    add(place(new THREE.Mesh(new THREE.PlaneGeometry(0.032, 0.03), m.glass), [0, y + 0.021, z - 0.022]));
    add(place(new THREE.Mesh(new THREE.SphereGeometry(0.0032, 8, 8), m.sight), [0, y + 0.021, z - 0.022]));
  };

  if (weaponId === 'rifle') {
    // Upper + Lower Receiver chanfrados
    regP(place(new THREE.Mesh(new RoundedBoxGeometry(0.056, 0.062, 0.30, 3, 0.01), m.primary), [0, 0.044, -0.06]));
    regP(place(new THREE.Mesh(new RoundedBoxGeometry(0.05, 0.042, 0.25, 2, 0.008), m.primary), [0, 0.002, -0.07]));
    // Handguard M-LOK ventilado
    regS(place(new THREE.Mesh(new RoundedBoxGeometry(0.052, 0.056, 0.27, 3, 0.01), m.secondary), [0, 0.034, -0.34]));
    if (!thirdPerson) {
      for (let i = 0; i < 4; i++) {
        const vz = -0.25 - i * 0.052;
        for (const sx of [-1, 1]) {
          add(place(new THREE.Mesh(new RoundedBoxGeometry(0.006, 0.014, 0.032, 1, 0.002), m.darkMetal), [sx * 0.025, 0.036, vz]));
        }
      }
      // Parafusos/pinos do receiver
      for (const pz of [-0.14, 0.02]) {
        add(place(new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.056, 8), m.metal), [0, 0.004, pz], [0, 0, Math.PI / 2]));
      }
    }
    // Trilho superior + mira holo
    addTopRail(0.06, -0.45, 0.076, 0.028, 0.026);
    addHoloOptic(0.084, -0.05);
    // Angled foregrip sob o handguard
    add(place(new THREE.Mesh(new RoundedBoxGeometry(0.028, 0.038, 0.075, 2, 0.008), m.accent), [0, -0.005, -0.31], [0.22, 0, 0]));
    // Buffer tube + coronha tática ajustável + soleira emborrachada
    add(place(new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.22, 12), m.darkMetal), [0, 0.04, 0.14], [Math.PI / 2, 0, 0]));
    regS(place(new THREE.Mesh(new RoundedBoxGeometry(0.044, 0.092, 0.18, 2, 0.01), m.secondary), [0, 0.016, 0.22]));
    add(place(new THREE.Mesh(new RoundedBoxGeometry(0.046, 0.098, 0.022, 2, 0.006), m.accent), [0, 0.014, 0.31]));
    // Cano + bloco de gás + quebra-chamas ranhurado
    add(place(new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.012, 0.30, 12), m.metal), [0, 0.042, -0.48], [Math.PI / 2, 0, 0]));
    add(place(new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.058, 12), m.darkMetal), [0, 0.042, -0.61], [Math.PI / 2, 0, 0]));
    // Alça frontal rebatida
    add(place(new THREE.Mesh(new RoundedBoxGeometry(0.012, 0.038, 0.018, 2, 0.002), m.darkMetal), [0, 0.092, -0.44]));
    // Empunhadura texturizada + guarda-mato
    add(place(new THREE.Mesh(new RoundedBoxGeometry(0.036, 0.125, 0.052, 2, 0.01), m.accent), [0, -0.058, 0.032], [0.28, 0, 0]));
    add(place(new THREE.Mesh(new RoundedBoxGeometry(0.014, 0.008, 0.065, 1, 0.002), m.darkMetal), [0, -0.032, -0.025]));
    add(place(new THREE.Mesh(new RoundedBoxGeometry(0.008, 0.026, 0.008, 1, 0.002), m.metal), [0, -0.02, -0.018], [0.3, 0, 0]));
    // Janela de ejeção + ferrolho móvel
    add(place(new THREE.Mesh(new RoundedBoxGeometry(0.012, 0.022, 0.072, 1, 0.002), m.darkMetal), [0.026, 0.046, -0.095]));
    const slide = new THREE.Group();
    slide.add(place(new THREE.Mesh(new RoundedBoxGeometry(0.014, 0.018, 0.062, 2, 0.003), m.metal), [0.025, 0.046, -0.095]));
    // Alavanca de manejo traseira
    slide.add(place(new THREE.Mesh(new RoundedBoxGeometry(0.048, 0.012, 0.018, 1, 0.003), m.darkMetal), [0, 0.066, 0.088]));
    root.add(slide);
    root.userData.slideGroup = slide;
    // Carregador PMAG nervurado
    const mag = new THREE.Group();
    mag.add(place(new THREE.Mesh(new RoundedBoxGeometry(0.034, 0.165, 0.06, 2, 0.008), m.accent), [0, -0.095, -0.14], [-0.16, 0, 0]));
    mag.add(place(new THREE.Mesh(new RoundedBoxGeometry(0.038, 0.018, 0.066, 1, 0.004), m.darkMetal), [0, -0.172, -0.155], [-0.16, 0, 0]));
    root.add(mag);
    root.userData.magazine = mag;

    attachMuzzleFlash(root, new THREE.Vector3(0, 0.042, -0.65), 1.15);
  } else if (weaponId === 'ak') {
    // Receiver estampado + tampa nervurada + rebites
    regP(place(new THREE.Mesh(new RoundedBoxGeometry(0.058, 0.084, 0.34, 3, 0.009), m.primary), [0, 0.03, -0.07]));
    for (let r = 0; r < 3; r++) {
      add(place(new THREE.Mesh(new RoundedBoxGeometry(0.042, 0.008, 0.2, 1, 0.002), m.darkMetal), [0, 0.074, -0.04 - r * 0.002]));
    }
    if (!thirdPerson) {
      for (const rz of [-0.18, -0.12, 0.04]) {
        add(place(new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.062, 6), m.metal), [0, 0.018, rz], [0, 0, Math.PI / 2]));
      }
    }
    // Guarda-mão duplo em madeira + aberturas de ventilação
    add(place(new THREE.Mesh(new RoundedBoxGeometry(0.054, 0.042, 0.21, 2, 0.01), m.wood), [0, 0.016, -0.32]));
    add(place(new THREE.Mesh(new RoundedBoxGeometry(0.046, 0.028, 0.17, 2, 0.008), m.wood), [0, 0.058, -0.31]));
    // Coronha em madeira + chapa metálica traseira
    add(place(new THREE.Mesh(new RoundedBoxGeometry(0.046, 0.10, 0.24, 2, 0.012), m.wood), [0, -0.004, 0.21], [-0.12, 0, 0]));
    add(place(new THREE.Mesh(new RoundedBoxGeometry(0.048, 0.102, 0.016, 1, 0.003), m.darkMetal), [0, -0.018, 0.33], [-0.12, 0, 0]));
    // Cano, tubo de gás, vareta de limpeza e quebra-chamas chanfrado
    add(place(new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.34, 12), m.metal), [0, 0.044, -0.49], [Math.PI / 2, 0, 0]));
    add(place(new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.24, 10), m.darkMetal), [0, 0.07, -0.36], [Math.PI / 2, 0, 0]));
    add(place(new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.30, 8), m.metal), [0, 0.024, -0.49], [Math.PI / 2, 0, 0]));
    add(place(new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.015, 0.042, 10), m.darkMetal), [0, 0.044, -0.65], [Math.PI / 2, 0, 0]));
    // Empunhadura de madeira + guarda-mato
    add(place(new THREE.Mesh(new RoundedBoxGeometry(0.038, 0.125, 0.052, 2, 0.01), m.wood), [0, -0.058, 0.04], [0.28, 0, 0]));
    add(place(new THREE.Mesh(new RoundedBoxGeometry(0.014, 0.008, 0.06, 1, 0.002), m.darkMetal), [0, -0.032, -0.02]));
    // Carregador banana de aço nervurado
    const mag = new THREE.Group();
    mag.add(place(new THREE.Mesh(new RoundedBoxGeometry(0.036, 0.115, 0.068, 2, 0.008), m.darkMetal), [0, -0.065, -0.14], [-0.22, 0, 0]));
    mag.add(place(new THREE.Mesh(new RoundedBoxGeometry(0.036, 0.115, 0.068, 2, 0.008), m.darkMetal), [0, -0.158, -0.188], [-0.42, 0, 0]));
    mag.add(place(new THREE.Mesh(new RoundedBoxGeometry(0.04, 0.016, 0.072, 1, 0.003), m.metal), [0, -0.21, -0.215], [-0.42, 0, 0]));
    root.add(mag);
    root.userData.magazine = mag;
    // Alça traseira + torre frontal
    add(place(new THREE.Mesh(new RoundedBoxGeometry(0.032, 0.024, 0.042, 2, 0.004), m.darkMetal), [0, 0.088, -0.05]));
    add(place(new THREE.Mesh(new RoundedBoxGeometry(0.014, 0.048, 0.018, 2, 0.002), m.darkMetal), [0, 0.082, -0.58]));
    add(place(new THREE.Mesh(new THREE.SphereGeometry(0.004, 8, 8), m.sight), [0, 0.095, -0.58]));
    const slide = new THREE.Group();
    slide.add(place(new THREE.Mesh(new RoundedBoxGeometry(0.034, 0.018, 0.052, 2, 0.004), m.metal), [0.03, 0.048, -0.09]));
    root.add(slide);
    root.userData.slideGroup = slide;

    attachMuzzleFlash(root, new THREE.Vector3(0, 0.046, -0.68), 1.3);
  } else if (weaponId === 'smg') {
    regP(place(new THREE.Mesh(new RoundedBoxGeometry(0.052, 0.076, 0.27, 3, 0.01), m.primary), [0, 0.034, -0.07]));
    regS(place(new THREE.Mesh(new RoundedBoxGeometry(0.048, 0.054, 0.15, 2, 0.008), m.secondary), [0, 0.032, -0.25]));
    // Supressor compacto com anéis
    add(place(new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.16, 14), m.darkMetal), [0, 0.038, -0.39], [Math.PI / 2, 0, 0]));
    if (!thirdPerson) {
      for (const rz of [-0.34, -0.39, -0.44]) {
        add(place(new THREE.Mesh(new THREE.TorusGeometry(0.0185, 0.0022, 6, 14), m.metal), [0, 0.038, rz]));
      }
    }
    addTopRail(0.04, -0.30, 0.076, 0.026, 0.024);
    addHoloOptic(0.082, -0.055);
    // Empunhadura vertical + grip principal
    add(place(new THREE.Mesh(new RoundedBoxGeometry(0.028, 0.092, 0.032, 2, 0.008), m.accent), [0, -0.04, -0.24]));
    add(place(new THREE.Mesh(new RoundedBoxGeometry(0.036, 0.115, 0.048, 2, 0.01), m.accent), [0, -0.054, 0.03], [0.24, 0, 0]));
    // Coronha dobrável esqueletizada
    add(place(new THREE.Mesh(new RoundedBoxGeometry(0.018, 0.012, 0.14, 1, 0.003), m.darkMetal), [0, 0.045, 0.12]));
    add(place(new THREE.Mesh(new RoundedBoxGeometry(0.018, 0.012, 0.14, 1, 0.003), m.darkMetal), [0, -0.005, 0.12]));
    regS(place(new THREE.Mesh(new RoundedBoxGeometry(0.032, 0.082, 0.024, 2, 0.006), m.secondary), [0, 0.02, 0.19]));
    // Carregador reto longo
    const mag = new THREE.Group();
    mag.add(place(new THREE.Mesh(new RoundedBoxGeometry(0.026, 0.185, 0.042, 2, 0.006), m.darkMetal), [0, -0.105, -0.11]));
    mag.add(place(new THREE.Mesh(new RoundedBoxGeometry(0.03, 0.014, 0.046, 1, 0.003), m.metal), [0, -0.196, -0.11]));
    root.add(mag);
    root.userData.magazine = mag;
    const slide = new THREE.Group();
    slide.add(place(new THREE.Mesh(new RoundedBoxGeometry(0.022, 0.016, 0.048, 2, 0.003), m.metal), [-0.026, 0.048, -0.11]));
    root.add(slide);
    root.userData.slideGroup = slide;

    attachMuzzleFlash(root, new THREE.Vector3(0, 0.038, -0.49), 0.92);
  } else if (weaponId === 'shotgun') {
    regP(place(new THREE.Mesh(new RoundedBoxGeometry(0.058, 0.082, 0.28, 3, 0.011), m.primary), [0, 0.03, -0.07]));
    // Cano largo + heat shield + tubo carregador
    add(place(new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.018, 0.54, 14), m.metal), [0, 0.048, -0.42], [Math.PI / 2, 0, 0]));
    add(place(new THREE.Mesh(new RoundedBoxGeometry(0.04, 0.018, 0.28, 2, 0.006), m.darkMetal), [0, 0.06, -0.36]));
    add(place(new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.45, 12), m.darkMetal), [0, 0.012, -0.37], [Math.PI / 2, 0, 0]));
    // Abraçadeira frontal
    add(place(new THREE.Mesh(new RoundedBoxGeometry(0.038, 0.066, 0.026, 2, 0.005), m.darkMetal), [0, 0.03, -0.56]));
    // Porta-cartuchos lateral com 4 cartuchos vermelhos e base de latão!
    if (!thirdPerson) {
      add(place(new THREE.Mesh(new RoundedBoxGeometry(0.012, 0.046, 0.145, 1, 0.003), m.darkMetal), [-0.032, 0.032, -0.075]));
      for (let i = 0; i < 4; i++) {
        const sz = -0.125 + i * 0.034;
        add(place(new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.056, 8), m.shellRed), [-0.041, 0.034, sz]));
        add(place(new THREE.Mesh(new THREE.CylinderGeometry(0.0105, 0.0105, 0.016, 8), m.brass), [-0.041, 0.01, sz]));
      }
    }
    // Janela de ejeção lateral direita
    add(place(new THREE.Mesh(new RoundedBoxGeometry(0.01, 0.028, 0.078, 1, 0.002), m.brass), [0.028, 0.036, -0.09]));
    // Pump texturizado móvel
    const pump = new THREE.Group();
    const pumpMesh = new THREE.Mesh(new RoundedBoxGeometry(0.062, 0.054, 0.16, 3, 0.012), m.secondary);
    pumpMesh.position.set(0, 0.004, -0.32);
    pump.add(pumpMesh);
    if (!thirdPerson) {
      for (let i = 0; i < 5; i++) {
        const rMesh = new THREE.Mesh(new RoundedBoxGeometry(0.066, 0.046, 0.01, 1, 0.002), m.darkMetal);
        rMesh.position.set(0, 0.002, -0.26 - i * 0.028);
        pump.add(rMesh);
      }
    }
    root.add(pump);
    skinSecondaryMeshes.push(pumpMesh);
    root.userData.slideGroup = pump;
    // Coronha + soleira + grip
    regS(place(new THREE.Mesh(new RoundedBoxGeometry(0.048, 0.105, 0.24, 3, 0.014), m.secondary), [0, -0.025, 0.19], [-0.22, 0, 0]));
    add(place(new THREE.Mesh(new RoundedBoxGeometry(0.05, 0.11, 0.022, 2, 0.006), m.accent), [0, -0.048, 0.31], [-0.22, 0, 0]));
    add(place(new THREE.Mesh(new RoundedBoxGeometry(0.04, 0.125, 0.054, 2, 0.012), m.accent), [0, -0.06, 0.035], [0.28, 0, 0]));
    // Mira frontal fibra óptica
    add(place(new THREE.Mesh(new THREE.SphereGeometry(0.0075, 10, 10), m.sight), [0, 0.072, -0.66]));

    attachMuzzleFlash(root, new THREE.Vector3(0, 0.046, -0.70), 1.65);
  } else if (weaponId === 'sniper') {
    // === AWP-X MAGNUM — Rifle Sniper Bolt-Action com luneta detalhada ===
    const chassis = new THREE.Mesh(new RoundedBoxGeometry(0.058, 0.088, 0.72, 3, 0.012), m.primary);
    chassis.position.set(0, -0.008, -0.14);
    regP(chassis);

    // Coronha ergonômica com apoio de bochecha e soleira emborrachada
    regP(place(new THREE.Mesh(new RoundedBoxGeometry(0.054, 0.11, 0.34, 3, 0.014), m.primary), [0, -0.024, 0.34]));
    add(place(new THREE.Mesh(new RoundedBoxGeometry(0.050, 0.028, 0.14, 2, 0.006), m.secondary), [0, 0.038, 0.34]));
    add(place(new THREE.Mesh(new RoundedBoxGeometry(0.056, 0.118, 0.032, 2, 0.005), m.darkMetal), [0, -0.024, 0.51]));
    // Abertura thumbhole na coronha
    add(place(new THREE.Mesh(new RoundedBoxGeometry(0.060, 0.052, 0.11, 2, 0.006), m.darkMetal), [0, -0.032, 0.24]));

    // Empunhadura
    regS(place(new THREE.Mesh(new RoundedBoxGeometry(0.044, 0.115, 0.056, 2, 0.010), m.secondary), [0, -0.085, 0.11], [-0.24, 0, 0]));

    // Carregador destacável longo
    add(place(new THREE.Mesh(new RoundedBoxGeometry(0.040, 0.135, 0.085, 2, 0.006), m.darkMetal), [0, -0.095, -0.08]));

    // Receiver metálico superior + trilho Picatinny
    add(place(new THREE.Mesh(new RoundedBoxGeometry(0.052, 0.054, 0.30, 2, 0.008), m.darkMetal), [0, 0.038, -0.02]));
    add(place(new THREE.Mesh(new RoundedBoxGeometry(0.034, 0.014, 0.26, 1, 0.002), m.darkMetal), [0, 0.068, -0.03]));

    // Alavanca do ferrolho (bolt-action)
    add(place(new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.072, 8), m.darkMetal), [0.048, 0.034, 0.06], [0, 0, Math.PI / 2.2]));
    add(place(new THREE.Mesh(new THREE.SphereGeometry(0.014, 10, 8), m.secondary), [0.082, 0.022, 0.06]));

    // Cano longo pesado + freio de boca (muzzle brake)
    add(place(new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.020, 0.72, 12), m.darkMetal), [0, 0.044, -0.58], [Math.PI / 2, 0, 0]));
    add(place(new THREE.Mesh(new RoundedBoxGeometry(0.042, 0.034, 0.085, 2, 0.005), m.darkMetal), [0, 0.044, -0.95]));

    // Bipé recolhido sob o guarda-mão
    for (const sx of [-1, 1]) {
      add(place(new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.22, 8), m.darkMetal), [sx * 0.032, -0.058, -0.56], [Math.PI / 2, 0, 0]));
    }

    // Luneta telescópica de alta precisão (anéis, tubo, objetiva, torres e lente)
    for (const zOff of [-0.08, 0.04]) {
      add(place(new THREE.Mesh(new RoundedBoxGeometry(0.040, 0.046, 0.024, 2, 0.004), m.darkMetal), [0, 0.095, zOff]));
    }
    add(place(new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.28, 14), m.darkMetal), [0, 0.118, -0.03], [Math.PI / 2, 0, 0]));
    // Ocular (trás) e Objetiva larga (frente)
    add(place(new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.022, 0.065, 14), m.darkMetal), [0, 0.118, 0.13], [Math.PI / 2, 0, 0]));
    add(place(new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.022, 0.11, 14), m.darkMetal), [0, 0.118, -0.22], [Math.PI / 2, 0, 0]));
    // Torres de elevação e lateralidade
    add(place(new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.024, 10), m.secondary), [0, 0.146, -0.02]));
    add(place(new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.022, 10), m.secondary), [0.028, 0.118, -0.02], [0, 0, Math.PI / 2]));
    // Lente com reflexo azulado discreto
    const lensMat = new THREE.MeshStandardMaterial({ color: 0x17324d, roughness: 0.08, metalness: 0.9 });
    add(place(new THREE.Mesh(new THREE.CircleGeometry(0.031, 14), lensMat), [0, 0.118, -0.276], [0, Math.PI, 0]));
    add(place(new THREE.Mesh(new THREE.CircleGeometry(0.022, 14), lensMat), [0, 0.118, 0.163]));

    attachMuzzleFlash(root, [0, 0.044, -1.0], 1.55);

  } else if (weaponId === 'pistol') {
    const frame = new THREE.Mesh(new RoundedBoxGeometry(0.05, 0.042, 0.255, 3, 0.008), m.accent);
    frame.position.set(0, 0.012, -0.058);
    add(frame);
    // Trilho tático frontal
    add(place(new THREE.Mesh(new RoundedBoxGeometry(0.038, 0.016, 0.10, 2, 0.004), m.darkMetal), [0, -0.015, -0.115]));
    // Guarda-mato + gatilho
    add(place(new THREE.Mesh(new RoundedBoxGeometry(0.016, 0.008, 0.058, 1, 0.002), m.darkMetal), [0, -0.034, -0.018]));
    add(place(new THREE.Mesh(new RoundedBoxGeometry(0.008, 0.024, 0.008, 1, 0.002), m.metal), [0, -0.02, -0.01], [0.28, 0, 0]));
    // Empunhadura stippled
    const grip = new THREE.Mesh(new RoundedBoxGeometry(0.048, 0.145, 0.066, 3, 0.014), m.secondary);
    grip.position.set(0, -0.072, 0.048);
    grip.rotation.x = 0.21;
    regS(grip);
    const mag = new THREE.Group();
    mag.add(place(new THREE.Mesh(new RoundedBoxGeometry(0.036, 0.105, 0.05, 2, 0.006), m.darkMetal), [0, -0.092, 0.054], [0.21, 0, 0]));
    mag.add(place(new THREE.Mesh(new RoundedBoxGeometry(0.048, 0.016, 0.064, 2, 0.004), m.accent), [0, -0.146, 0.066], [0.21, 0, 0]));
    root.add(mag);
    root.userData.magazine = mag;

    const slideGroup = new THREE.Group();
    const slide = new THREE.Mesh(new RoundedBoxGeometry(0.052, 0.042, 0.26, 4, 0.01), m.primary);
    slide.position.set(0, 0.052, -0.06);
    slideGroup.add(slide);
    skinPrimaryMeshes.push(slide);
    // Ranhuras do ferrolho + janela de ejeção
    slideGroup.add(place(new THREE.Mesh(new RoundedBoxGeometry(0.02, 0.02, 0.058, 1, 0.002), m.metal), [0.02, 0.058, -0.048]));
    for (let i = 0; i < 4; i++) {
      slideGroup.add(place(new THREE.Mesh(new RoundedBoxGeometry(0.055, 0.024, 0.006, 1, 0.002), m.darkMetal), [0, 0.052, 0.012 + i * 0.015]));
    }
    // Mira traseira 2 pontos + frontal brilhante
    for (const sx of [-0.013, 0.013]) {
      slideGroup.add(place(new THREE.Mesh(new RoundedBoxGeometry(0.012, 0.014, 0.016, 2, 0.003), m.darkMetal), [sx, 0.078, 0.05]));
      slideGroup.add(place(new THREE.Mesh(new THREE.SphereGeometry(0.0028, 6, 6), m.sight), [sx, 0.079, 0.058]));
    }
    slideGroup.add(place(new THREE.Mesh(new RoundedBoxGeometry(0.009, 0.016, 0.015, 2, 0.002), m.darkMetal), [0, 0.079, -0.175]));
    slideGroup.add(place(new THREE.Mesh(new THREE.SphereGeometry(0.0038, 8, 8), m.brass), [0, 0.081, -0.168]));
    root.add(slideGroup);
    root.userData.slideGroup = slideGroup;

    add(place(new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.255, 14), m.metal), [0, 0.048, -0.105], [Math.PI / 2, 0, 0]));
    attachMuzzleFlash(root, new THREE.Vector3(0, 0.05, -0.265), 0.95);
  } else if (weaponId === 'knife') {
    const bladeMat = new THREE.MeshStandardMaterial({
      color: 0xc2bdb4,
      roughnessMap: getGunmetalPBR().roughnessMap,
      bumpMap: getGunmetalPBR().bumpMap,
      bumpScale: 0.002,
      roughness: 0.24,
      metalness: 0.94,
    });
    const handle = new THREE.Mesh(new RoundedBoxGeometry(0.036, 0.046, 0.13, 3, 0.013), m.secondary);
    handle.position.set(0, 0, 0.065);
    regS(handle);
    // Cordão / anéis de aderência no cabo
    for (let i = 0; i < 4; i++) {
      add(place(new THREE.Mesh(new RoundedBoxGeometry(0.036, 0.044, 0.01, 2, 0.003), m.darkMetal), [0, 0, 0.025 + i * 0.026]));
    }
    add(place(new THREE.Mesh(new RoundedBoxGeometry(0.056, 0.074, 0.014, 2, 0.004), m.brass), [0, 0.004, -0.004]));
    add(place(new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.022, 10), m.darkMetal), [0, 0, 0.136], [Math.PI / 2, 0, 0]));

    const shape = new THREE.Shape();
    shape.moveTo(0, -0.018);
    shape.quadraticCurveTo(0.14, -0.022, 0.185, -0.014);
    shape.quadraticCurveTo(0.219, -0.005, 0.248, 0.012);
    shape.quadraticCurveTo(0.211, 0.022, 0.195, 0.024);
    shape.lineTo(0.025, 0.024);
    shape.quadraticCurveTo(0.006, 0.024, 0, 0.013);
    shape.closePath();
    const bGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.008, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.002, bevelSegments: 2 });
    bGeo.rotateY(Math.PI / 2);
    bGeo.translate(-0.004, 0, 0);
    add(place(new THREE.Mesh(bGeo, bladeMat), [0, 0, -0.008]));
    regP(place(new THREE.Mesh(new RoundedBoxGeometry(0.011, 0.012, 0.165, 2, 0.002), m.primary), [0, 0.019, -0.09]));
    // Fuller central
    add(place(new THREE.Mesh(new RoundedBoxGeometry(0.0115, 0.006, 0.13, 1, 0.001), m.darkMetal), [0, 0.006, -0.088]));
  }

  const muzzle = root.userData.muzzleAnchor;
  if (muzzle && MUZZLE_RADII[weaponId]) {
    const [outer, inner] = MUZZLE_RADII[weaponId];
    const lip = new THREE.LatheGeometry([
      new THREE.Vector2(outer, 0),
      new THREE.Vector2(outer, 0.011),
      new THREE.Vector2(outer - 0.0015, 0.014),
      new THREE.Vector2(inner, 0.014),
      new THREE.Vector2(inner, 0),
    ], thirdPerson ? 10 : 16);
    const crown = add(new THREE.Mesh(lip, m.darkMetal));
    crown.rotation.x = -Math.PI / 2;
    crown.position.copy(muzzle.position);
    crown.position.z += 0.012;
    const bore = add(new THREE.Mesh(new THREE.CircleGeometry(inner, 12),
      new THREE.MeshBasicMaterial({ color: 0x0a0908 })));
    bore.rotation.y = Math.PI;
    bore.position.copy(crown.position);
    bore.position.z -= 0.004;
  }

  root.userData.weaponId = weaponId;
  root.userData.gripCenter = new THREE.Vector3(...(GRIP_CENTERS[weaponId] || GRIP_CENTERS.pistol));
  root.userData.supportCenter = SUPPORT_CENTERS[weaponId]
    ? new THREE.Vector3(...SUPPORT_CENTERS[weaponId])
    : null;
  root.userData.skinPrimaryMeshes = skinPrimaryMeshes;
  root.userData.skinSecondaryMeshes = skinSecondaryMeshes;
  return root;
}

export function applyWeaponSkin(weaponGroup, skinId = 'matte_black') {
  if (!weaponGroup) return;
  const skin = WEAPON_SKINS[skinId] || WEAPON_SKINS.matte_black;
  const prim = weaponGroup.userData.skinPrimaryMeshes || [];
  const sec = weaponGroup.userData.skinSecondaryMeshes || [];
  for (const mesh of prim) {
    if (mesh.material?.color) {
      mesh.material.color.setHex(skin.primary);
      mesh.material.roughness = Math.max(0.32, skin.roughness * 0.92);
      mesh.material.metalness = Math.max(0.35, skin.metalness);
    }
  }
  for (const mesh of sec) {
    if (mesh.material?.color) {
      mesh.material.color.setHex(skin.secondary);
      mesh.material.roughness = Math.min(0.92, skin.roughness + 0.1);
      mesh.material.metalness = Math.max(0.1, skin.metalness * 0.65);
    }
  }
}

export function createGrenadeMesh(type = 'frag') {
  const g = new THREE.Group();
  const bodyColor = type === 'flash' ? 0xc2b9a5 : type === 'smoke' ? 0x5c6870 : 0x4b5c3f;
  const bandColor = type === 'flash' ? 0xf5d76e : type === 'smoke' ? 0x38bdf8 : 0xd9483b;
  const bodyMat = new THREE.MeshStandardMaterial({ color: bodyColor, roughness: 0.72, metalness: 0.35 });
  const bandMat = new THREE.MeshStandardMaterial({ color: bandColor, roughness: 0.55, metalness: 0.2 });
  const metalMat = new THREE.MeshStandardMaterial({ color: 0x3a3734, roughness: 0.45, metalness: 0.75 });

  const body =
    type === 'frag'
      ? new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 10), bodyMat)
      : new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.19, 10), bodyMat);
  body.scale.y = type === 'frag' ? 1.2 : 1.0;
  body.castShadow = true;
  g.add(body);

  const band = new THREE.Mesh(new THREE.CylinderGeometry(type === 'frag' ? 0.087 : 0.063, type === 'frag' ? 0.087 : 0.063, 0.028, 12), bandMat);
  g.add(band);

  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.032, 0.045, 8), metalMat);
  cap.position.y = type === 'frag' ? 0.11 : 0.105;
  g.add(cap);

  return g;
}
