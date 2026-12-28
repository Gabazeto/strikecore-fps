import * as THREE from 'three';

export const SUN_POSITION = new THREE.Vector3(28, 25, 22);

export function addArenaEffects(group) {
  // Poça d'água leve (substitui o Reflector que re-renderizava a cena inteira 2× por frame)
  const puddle = new THREE.Mesh(
    new THREE.CircleGeometry(1, 20),
    new THREE.MeshStandardMaterial({
      color: 0x3b4448,
      roughness: 0.08,
      metalness: 0.72,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
    })
  );
  puddle.rotation.x = -Math.PI / 2;
  puddle.scale.set(2.7, 0.95, 1);
  puddle.position.set(-11.6, 0.018, 2.8);
  group.add(puddle);

  const random = (() => {
    let state = 4187;
    return () => {
      state = (state * 16807) % 2147483647;
      return state / 2147483647;
    };
  })();
  const positions = new Float32Array(180 * 3);
  for (let i = 0; i < positions.length; i += 3) {
    positions[i] = (random() - 0.5) * 46;
    positions[i + 1] = 0.25 + random() * 3.25;
    positions[i + 2] = (random() - 0.5) * 46;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const clock = { value: 0 };
  const dust = new THREE.Points(geometry, new THREE.ShaderMaterial({
    uniforms: { time: clock },
    transparent: true,
    depthWrite: false,
    vertexShader: `
      uniform float time;
      varying float opacity;
      void main() {
        float phase = position.x * 3.0 + position.z;
        vec3 drift = position;
        drift.x = mod(position.x + time * 0.43 + 23.0, 46.0) - 23.0;
        drift.y += sin(time * 0.74 + phase) * 0.19;
        drift.z += cos(time * 0.49 + phase) * 0.48;
        vec4 view = modelViewMatrix * vec4(drift, 1.0);
        float distanceToCamera = -view.z;
        opacity = smoothstep(0.3, 1.8, distanceToCamera) *
          (1.0 - smoothstep(12.0, 30.0, distanceToCamera));
        gl_PointSize = clamp(15.0 / max(distanceToCamera, 1.0), 1.5, 6.0);
        gl_Position = projectionMatrix * view;
      }
    `,
    fragmentShader: `
      varying float opacity;
      void main() {
        float radius = length(gl_PointCoord - 0.5);
        gl_FragColor = vec4(0.73, 0.52, 0.30, (1.0 - smoothstep(0.04, 0.5, radius)) * opacity * 0.32);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  }));
  group.add(dust);
  return clock;
}

export class WorldEffects {
  constructor(renderer) {
    this.renderer = renderer;
  }

  resize() {
    // Sem RenderTarget offscreen pesado: renderização direta 1-pass na tela
  }

  render(scene, camera, arena, dt, _motionBlur = false) {
    if (arena?.dustClock) arena.dustClock.value += dt;
    this.renderer.setRenderTarget(null);
    this.renderer.clear();
    this.renderer.render(scene, camera);
  }
}
