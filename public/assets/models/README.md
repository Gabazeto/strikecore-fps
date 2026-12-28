# Modelos 3D Customizados (`.glb` / `.gltf`)

Coloque seus arquivos `.glb` ou `.gltf` nesta pasta (`public/assets/models/`).

Para ativar qualquer modelo customizado sem alterar a lógica do jogo, abra:
`public/js/config.js`

E altere `useExternal` para `true` em `ASSET_CONFIG`:

```js
export const ASSET_CONFIG = {
  pistol: {
    useExternal: true,
    url: './assets/models/pistol.glb',
    scale: [1, 1, 1],
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    targetSize: 0.42,
  },
  player: {
    useExternal: true,
    url: './assets/models/character.glb',
    scale: [1, 1, 1],
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    targetHeight: 1.85,
  },
  crate: {
    useExternal: true,
    url: './assets/models/crate.glb',
    scale: [1, 1, 1],
    position: [0, 0, 0],
    rotation: [0, 0, 0],
  },
  pillar: {
    useExternal: true,
    url: './assets/models/pillar.glb',
    scale: [1, 1, 1],
    position: [0, 0, 0],
    rotation: [0, 0, 0],
  },
};
```

> **Fallback automático:** Se `useExternal` estiver `false` ou o arquivo `.glb` falhar ao carregar, o `AssetLoader` mantém automaticamente o modelo procedural em Three.js.
