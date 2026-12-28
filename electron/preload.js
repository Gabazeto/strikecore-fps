const { contextBridge, ipcRenderer } = require('electron');

/**
 * Ponte segura entre o processo principal do Electron (Auto-Updater)
 * e o frontend WebGL do jogo.
 */
contextBridge.exposeInMainWorld('desktopAPI', {
  isDesktop: true,
  getVersion: () => ipcRenderer.invoke('app:get-version'),
  getLocalPort: () => ipcRenderer.invoke('app:get-local-port'),
  getScreenInfo: () => ipcRenderer.invoke('display:get-screen-info'),
  setDisplaySettings: (opts) => ipcRenderer.invoke('display:set-settings', opts),
  checkForUpdates: () => ipcRenderer.invoke('updater:check'),
  quitApp: () => ipcRenderer.send('app:quit'),
  onUpdaterEvent: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('updater:event', listener);
    return () => ipcRenderer.removeListener('updater:event', listener);
  },
});
