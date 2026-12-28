const path = require('path');
const fs = require('fs');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const { app, BrowserWindow, ipcMain, Menu, screen } = require('electron');
const { autoUpdater } = require('electron-updater');

// Força aceleração de hardware GPU no Electron/Windows (evita cair em SwiftShader CPU ~2 FPS)
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('enable-webgl');
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-zero-copy');

// Configuração segura do Auto-Updater (baixa e instala automaticamente)
autoUpdater.autoDownload = true;
autoUpdater.autoInstallOnAppQuit = true;
autoUpdater.allowPrerelease = false;

let mainWindow = null;
let localServer = null;
let localServerPort = null;

/**
 * Sobe um servidor Express + Socket.io em localhost (porta dinâmica) para:
 * 1. Servir o frontend com suporte total a ES Modules / importmap / GLTFLoader.
 * 2. Garantir funcionamento offline imediato no Modo Sozinho.
 */
function startEmbeddedServer() {
  return new Promise((resolve, reject) => {
    const expressApp = express();
    const server = http.createServer(expressApp);
    const publicDir = path.join(__dirname, '..', 'public');

    expressApp.use(express.static(publicDir));

    // Também disponibiliza Socket.io client localmente para fallback
    new Server(server, {
      cors: { origin: '*' },
    });

    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      localServer = server;
      localServerPort = addr.port;
      resolve(localServerPort);
    });

    server.on('error', reject);
  });
}

function sendUpdaterEvent(channel, payload = {}) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('updater:event', { type: channel, ...payload });
  }
}

function configureAutoUpdater() {
  autoUpdater.on('checking-for-update', () => {
    sendUpdaterEvent('checking', {
      message: 'Verificando atualizações...',
      version: app.getVersion(),
    });
  });

  autoUpdater.on('update-available', (info) => {
    sendUpdaterEvent('available', {
      message: `Nova versão v${info.version} encontrada! Iniciando download...`,
      version: info.version,
    });
  });

  autoUpdater.on('download-progress', (progress) => {
    const percent = Math.max(0, Math.min(100, Math.round(progress.percent || 0)));
    const transferredMB = ((progress.transferred || 0) / (1024 * 1024)).toFixed(1);
    const totalMB = ((progress.total || 0) / (1024 * 1024)).toFixed(1);
    const speedKB = Math.round((progress.bytesPerSecond || 0) / 1024);

    sendUpdaterEvent('progress', {
      percent,
      transferredMB,
      totalMB,
      speedKB,
      message: `Atualizando... ${percent}%`,
    });
  });

  autoUpdater.on('update-downloaded', (info) => {
    sendUpdaterEvent('downloaded', {
      version: info.version,
      message: 'Download concluído! Reiniciando jogo...',
    });

    // Pequeno atraso para o usuário ver 100% antes do restart automático
    setTimeout(() => {
      autoUpdater.quitAndInstall(false, true);
    }, 1200);
  });

  autoUpdater.on('update-not-available', () => {
    sendUpdaterEvent('not-available', {
      message: 'Jogo atualizado!',
      version: app.getVersion(),
    });
  });

  autoUpdater.on('error', (err) => {
    // Sem internet ou repositório placeholder: segue direto ao Menu Principal
    console.warn('[AutoUpdater] Erro ao verificar atualizações:', err?.message || err);
    sendUpdaterEvent('error', {
      message: 'Sem conexão com servidor de atualização. Abrindo o jogo...',
      version: app.getVersion(),
    });
  });
}

async function runUpdateCheck() {
  // Em modo de desenvolvimento (não empacotado), não há instalador NSIS para atualizar
  if (!app.isPackaged) {
    sendUpdaterEvent('checking', {
      message: 'Modo desenvolvimento — verificando versão...',
      version: app.getVersion(),
    });

    // Permite visualizar a barra de progresso em dev usando FORCE_UPDATE_PREVIEW=1
    if (process.env.FORCE_UPDATE_PREVIEW === '1') {
      let pct = 0;
      sendUpdaterEvent('available', { version: '1.0.1', message: 'Simulando atualização v1.0.1...' });
      const timer = setInterval(() => {
        pct = Math.min(100, pct + 10);
        sendUpdaterEvent('progress', {
          percent: pct,
          transferredMB: (pct * 0.48).toFixed(1),
          totalMB: '48.0',
          speedKB: 4200,
          message: `Atualizando... ${pct}%`,
        });
        if (pct >= 100) {
          clearInterval(timer);
          sendUpdaterEvent('not-available', { message: 'Simulação concluída!', version: app.getVersion() });
        }
      }, 220);
      return;
    }

    setTimeout(() => {
      sendUpdaterEvent('not-available', {
        message: 'Versão local pronta!',
        version: app.getVersion(),
      });
    }, 650);
    return;
  }

  // A edição portátil não carrega a configuração de atualização do instalador.
  if (!fs.existsSync(path.join(process.resourcesPath, 'app-update.yml'))) {
    sendUpdaterEvent('not-available', {
      message: 'Versão local pronta!',
      version: app.getVersion(),
    });
    return;
  }

  try {
    await autoUpdater.checkForUpdates();
  } catch (err) {
    console.warn('[AutoUpdater] Falha ao iniciar check:', err?.message || err);
    sendUpdaterEvent('error', {
      message: 'Não foi possível verificar atualizações.',
      version: app.getVersion(),
    });
  }
}

async function createMainWindow() {
  const port = await startEmbeddedServer();
  Menu.setApplicationMenu(null);

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 760,
    minWidth: 960,
    minHeight: 600,
    title: `Arena Strike FPS v${app.getVersion()}`,
    backgroundColor: '#231d17',
    autoHideMenuBar: true,
    show: false,
    icon: path.join(__dirname, '..', 'build', 'icon.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  await mainWindow.loadURL(`http://127.0.0.1:${port}/index.html`);
}

// IPC handlers
ipcMain.handle('app:get-version', () => app.getVersion());
ipcMain.handle('app:get-local-port', () => localServerPort);
ipcMain.handle('updater:check', async () => {
  await runUpdateCheck();
  return true;
});
ipcMain.on('app:quit', () => {
  app.quit();
});

// Controle nativo de Modo de Tela e Resolução (evita minimizar ou perder foco em chamadas redundantes)
let lastDisplayState = { mode: 'windowed', width: 1280, height: 760 };

ipcMain.handle('display:get-screen-info', () => {
  const display = screen.getPrimaryDisplay();
  return {
    width: display.size.width,
    height: display.size.height,
    workAreaWidth: display.workAreaSize.width,
    workAreaHeight: display.workAreaSize.height,
    scaleFactor: display.scaleFactor || 1,
  };
});

ipcMain.handle('display:set-settings', (_event, opts = {}) => {
  if (!mainWindow || mainWindow.isDestroyed()) return { ok: false };
  const mode = opts.displayMode || 'windowed';
  const rawRes = String(opts.resolution || '1280x720');
  const display = screen.getPrimaryDisplay();

  let targetW = display.workAreaSize.width;
  let targetH = display.workAreaSize.height;
  const match = rawRes.match(/^(\d+)x(\d+)$/i);
  if (match) {
    targetW = Math.max(960, Math.min(display.size.width, Number(match[1])));
    targetH = Math.max(600, Math.min(display.size.height, Number(match[2])));
  }

  // Se nada mudou de fato, NÃO mexe na janela (evita piscar, minimizar ou perder foco no Windows)
  const unchanged =
    lastDisplayState.mode === mode &&
    (mode !== 'windowed' || (lastDisplayState.width === targetW && lastDisplayState.height === targetH));

  if (mainWindow.isMinimized()) mainWindow.restore();

  if (!unchanged || opts.force === true) {
    if (mode === 'fullscreen') {
      if (!mainWindow.isFullScreen()) {
        mainWindow.setResizable(true);
        mainWindow.setFullScreen(true);
      }
    } else if (mode === 'borderless') {
      if (mainWindow.isFullScreen()) mainWindow.setFullScreen(false);
      mainWindow.setResizable(true);
      if (!mainWindow.isMaximized()) mainWindow.maximize();
    } else {
      if (mainWindow.isFullScreen()) mainWindow.setFullScreen(false);
      if (mainWindow.isMaximized()) mainWindow.unmaximize();
      mainWindow.setResizable(true);
      const [curW, curH] = mainWindow.getSize();
      if (curW !== targetW || curH !== targetH) {
        mainWindow.setSize(targetW, targetH);
        mainWindow.center();
      }
    }
    lastDisplayState = { mode, width: targetW, height: targetH };
  }

  // Garante que a janela permaneça visível e em foco após salvar
  if (!mainWindow.isVisible()) mainWindow.show();
  mainWindow.focus();

  return { ok: true, mode, width: targetW, height: targetH, changed: !unchanged };
});

// Evita múltiplas instâncias simultâneas do launcher
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    configureAutoUpdater();
    await createMainWindow();
  });

  app.on('window-all-closed', () => {
    if (localServer) {
      localServer.close();
      localServer = null;
    }
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
