import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { ASSET_CONFIG } from './config.js';

/**
 * Gerenciador de Assets 3D.
 * - Carrega modelos externos .glb / .gltf quando `useExternal: true` em ASSET_CONFIG.
 * - Usa SkeletonUtils.clone() automaticamente para modelos com esqueleto/animações (SkinnedMesh),
 *   garantindo que cada bot/jogador anime de forma independente.
 * - Faz cache seguro e cai automaticamente para o modelo procedural em caso de erro.
 */
export class AssetLoader {
  constructor(config = ASSET_CONFIG) {
    this.config = config;
    this.gltfLoader = new GLTFLoader();
    this.cache = new Map();
    this.pending = new Map();
  }

  /**
   * @param {string} key - Chave em ASSET_CONFIG ('pistol', 'player', 'crate', 'pillar', ...)
   * @param {() => THREE.Object3D} proceduralFactory
   * @returns {Promise<{ object: THREE.Object3D, animations: THREE.AnimationClip[], isExternal: boolean }>}
   */
  async loadModel(key, proceduralFactory) {
    const entry = this.config[key];
    if (!entry || !entry.useExternal || !entry.url) {
      return { object: proceduralFactory(), animations: [], isExternal: false };
    }

    try {
      const cached = await this._loadGLTFTemplate(entry.url);
      const hasSkinned = this._hasSkinnedMesh(cached.scene);
      const clone = hasSkinned
        ? SkeletonUtils.clone(cached.scene)
        : this._cloneWithMaterials(cached.scene);

      // Clona materiais para permitir flash de dano / cor por entidade
      clone.traverse((child) => {
        if (child.isMesh && child.material) {
          child.material = Array.isArray(child.material)
            ? child.material.map((m) => m.clone())
            : child.material.clone();
        }
      });

      this._applyTransform(clone, entry);
      this._configureShadows(clone);

      return {
        object: clone,
        animations: cached.animations || [],
        isExternal: true,
      };
    } catch (err) {
      console.warn(
        `[AssetLoader] Falha ao carregar "${key}" de "${entry.url}". Usando modelo procedural.`,
        err
      );
      return { object: proceduralFactory(), animations: [], isExternal: false };
    }
  }

  async _loadGLTFTemplate(url) {
    if (this.cache.has(url)) return this.cache.get(url);
    if (this.pending.has(url)) return this.pending.get(url);

    const promise = new Promise((resolve, reject) => {
      this.gltfLoader.load(
        url,
        (gltf) => {
          console.info(
            `[AssetLoader] Modelo externo carregado: ${url} (${gltf.animations?.length || 0} animações)`
          );
          const payload = { scene: gltf.scene, animations: gltf.animations || [] };
          this.cache.set(url, payload);
          this.pending.delete(url);
          resolve(payload);
        },
        undefined,
        (error) => {
          this.pending.delete(url);
          reject(error);
        }
      );
    });

    this.pending.set(url, promise);
    return promise;
  }

  _hasSkinnedMesh(root) {
    let found = false;
    root.traverse((c) => {
      if (c.isSkinnedMesh) found = true;
    });
    return found;
  }

  _cloneWithMaterials(source) {
    return source.clone(true);
  }

  _applyTransform(obj, entry) {
    if (entry.rotation) {
      obj.rotation.set(entry.rotation[0], entry.rotation[1], entry.rotation[2]);
    }

    if (entry.targetSize || entry.targetHeight) {
      obj.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(obj);
      const size = new THREE.Vector3();
      box.getSize(size);

      if (entry.targetHeight && size.y > 0) {
        obj.scale.multiplyScalar(entry.targetHeight / size.y);
      } else if (entry.targetSize) {
        const maxDim = Math.max(size.x, size.y, size.z);
        if (maxDim > 0) {
          obj.scale.multiplyScalar(entry.targetSize / maxDim);
        }
      }
    }

    if (entry.scale) {
      obj.scale.set(
        obj.scale.x * entry.scale[0],
        obj.scale.y * entry.scale[1],
        obj.scale.z * entry.scale[2]
      );
    }

    if (entry.position) {
      obj.position.set(entry.position[0], entry.position[1], entry.position[2]);
    }
  }

  _configureShadows(obj) {
    obj.traverse((child) => {
      if (child.isMesh) {
        child.castShadow = true;
        child.receiveShadow = true;
      }
    });
  }
}
