# ARENA STRIKE — FPS PvP 3D (Desktop + Auto-Updater)

Protótipo funcional e modular de **jogo FPS (Primeira Pessoa) PvP 3D** feito com **Three.js (WebGL)**, **HTML5/CSS3/ES Modules**, multiplayer em tempo real via **Node.js + Express + Socket.io**, empacotado como **aplicativo Windows (`.exe` NSIS)** com **Electron**, **electron-builder** e **atualização automática (`electron-updater` via GitHub Releases)**.

## Estrutura do Projeto

```text
/
├── package.json               # Scripts + config electron-builder (NSIS + GitHub Releases)
├── README.md
├── build/
│   ├── icon.png               # Ícone 256×256 do app
│   └── icon.ico               # Ícone Windows para .exe, instalador e atalho
├── electron/
│   ├── main.js                # Processo principal, servidor local embutido e auto-updater
│   └── preload.js             # Ponte segura IPC (window.desktopAPI)
├── server/
│   └── server.js              # Servidor dedicado Express + Socket.io (salas, sync, placar)
└── public/
    ├── index.html             # Launcher Auto-Update, Menu Principal (v1.0.0), HUD, Placar
    ├── style.css              # Estilo quente/fosco de alto contraste
    ├── game.js                # Loop principal, fluxo de launcher, Bots, PvP e partículas
    ├── assets/models/         # Pasta para seus arquivos .glb / .gltf customizados
    └── js/
        ├── config.js          # Configuração central + ASSET_CONFIG
        ├── assetLoader.js     # GLTFLoader com cache e fallback procedural
        ├── audio.js           # Áudio procedural (Web Audio API)
        ├── map.js             # Arena simétrica fosca e ensolarada
        ├── weapon.js          # Pistola 1ª pessoa (metal fosco, recoil, recarga, sem clipping)
        ├── player.js          # Controle FPS (Pointer Lock, WASD, Shift, Espaço, rampas)
        ├── entities.js        # Personagens foscos (hitbox cabeça/corpo e nametag)
        └── network.js         # Cliente Socket.io (local ou URL de servidor remoto)
```

## Como Executar

### 1. Instalar Node.js e dependências
Instale o **Node.js (v18+)** em https://nodejs.org/ e execute na pasta do projeto:

```bash
npm install
```

### 2. Rodar como App Desktop (Electron)
```bash
npm run electron
```
> Para testar visualmente a tela de **"Atualizando..."** com barra de progresso em modo dev (PowerShell):
> ```powershell
> $env:FORCE_UPDATE_PREVIEW="1"; npm run electron
> ```

### 3. Rodar no Navegador + Servidor Multiplayer
```bash
npm start
```
Abra `http://localhost:3000`.

Para jogadores no app desktop `.exe` jogarem online entre computadores diferentes, hospede `server/server.js` em um servidor Node.js (ex.: Render, Railway, VPS) e informe a URL em **Configurações → Servidor Multiplayer (opcional)**.

## Gerar Instalador Windows (`.exe` / NSIS)

```bash
npm run build
```
O instalador será gerado em `dist/` com ícone customizado, escolha de diretório, atalho no Menu Iniciar e **atalho na Área de Trabalho**.

## Configurar Atualização Automática (GitHub Releases)

1. Abra [package.json](package.json) e substitua os placeholders em `build.publish`:
   ```json
   "publish": [
     {
       "provider": "github",
       "owner": "SEU_USUARIO_GITHUB",
       "repo": "SEU_REPOSITORIO_AQUI",
       "releaseType": "release"
     }
   ]
   ```
2. Gere um token pessoal no GitHub com permissão `repo` e defina a variável `GH_TOKEN`:
   ```powershell
   $env:GH_TOKEN="seu_token_aqui"
   ```
3. Sempre que lançar uma atualização:
   - Incremente `"version"` no `package.json` (ex.: `1.0.0` → `1.0.1`).
   - Execute `npm run build:publish` (isso envia o `.exe` e o `latest.yml` para a GitHub Release).
4. Na próxima vez que os jogadores abrirem o app instalado, o **Launcher** verificará a nova versão automaticamente, exibirá *"Atualizando..."* com barra de progresso, baixará e reiniciará o jogo já atualizado.

## Substituindo Modelos 3D por `.glb` / `.gltf`
Coloque seus arquivos em `public/assets/models/` e mude `useExternal: true` em `ASSET_CONFIG` dentro de `public/js/config.js`.
