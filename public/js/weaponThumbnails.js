import * as THREE from 'three';
import { buildWeaponModel } from './weaponModels.js';

/**
 * Gera miniaturas PNG reais a partir dos próprios modelos 3D das armas
 * (com cache em memória para não re-renderizar ao reabrir o menu).
 */
const _thumbCache = new Map();

export function getWeaponThumbnails(weaponIds = ['rifle', 'ak', 'smg', 'shotgun', 'sniper', 'pistol'], skinId = 'matte_black') {
  const result = {};
  const missing = weaponIds.filter((id) => !_thumbCache.has(`${id}:${skinId}`));

  if (missing.length > 0) {
    const w = 320;
    const h = 150;
    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(w, h);
    renderer.setPixelRatio(1);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.2;

    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(28, w / h, 0.05, 10);
    cam.position.set(1.25, 0.28, -0.35);

    const hemi = new THREE.HemisphereLight(0xfff4df, 0x6b5642, 1.8);
    scene.add(hemi);
    const key = new THREE.DirectionalLight(0xffebc2, 2.4);
    key.position.set(2.5, 2.2, 1.2);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x9bc7eb, 1.4);
    rim.position.set(-2.0, 0.8, -2.0);
    scene.add(rim);

    for (const id of missing) {
      const model = buildWeaponModel(id, skinId, false);
      // Centraliza automaticamente e enquadra de perfil 3/4
      const box = new THREE.Box3().setFromObject(model);
      const center = new THREE.Vector3();
      const size = new THREE.Vector3();
      box.getCenter(center);
      box.getSize(size);
      model.position.sub(center);
      model.rotation.y = 0.14;
      scene.add(model);

      const maxDim = Math.max(size.z, size.y * 2.0, 0.25);
      const dist = maxDim * 1.45;
      cam.position.set(dist, size.y * 0.45, -dist * 0.12);
      cam.lookAt(0, 0, 0);

      renderer.clear();
      renderer.render(scene, cam);
      _thumbCache.set(`${id}:${skinId}`, renderer.domElement.toDataURL('image/png'));

      scene.remove(model);
      model.traverse((o) => {
        o.geometry?.dispose();
        if (o.material) {
          if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
          else o.material.dispose();
        }
      });
    }

    renderer.dispose();
    const gl = renderer.getContext();
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  }

  for (const id of weaponIds) {
    result[id] = _thumbCache.get(`${id}:${skinId}`) || '';
  }
  return result;
}
