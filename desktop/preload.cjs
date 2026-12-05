const { contextBridge, ipcRenderer } = require('electron');
const subscribe = (channel, callback) => {
  const listener = (_event, value) => callback(value);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
};

contextBridge.exposeInMainWorld(
  'stillvoiceDesktop',
  Object.freeze({
    overlayActive: () => ipcRenderer.invoke('stillvoice:overlay:active'),
    onOverlayActive: callback => subscribe('stillvoice:overlay:active', callback),
    overlayModel: () => ipcRenderer.invoke('stillvoice:overlay:model'),
    onOverlayModel: callback => subscribe('stillvoice:overlay:model', callback),
    overlayAction: (action, value) => ipcRenderer.invoke('stillvoice:overlay:action', action, value),
    publishOverlay: model => ipcRenderer.send('stillvoice:overlay:publish', model),
    onOverlayWorkspaceAction: callback => subscribe('stillvoice:overlay:workspace-action', callback),
    fullscreen: () => ipcRenderer.invoke('stillvoice:fullscreen:get'),
    focusLock: (enabled) => ipcRenderer.invoke('stillvoice:focus', enabled),
    shortcutState: (awake) => ipcRenderer.send('stillvoice:shortcut-state', awake === true),
    onFocusLock: callback => subscribe('stillvoice:focus-changed', callback),
    onStartShortcut: callback => subscribe('stillvoice:start-shortcut', callback),
    web: (kind, value) => ipcRenderer.invoke('stillvoice:web', kind, value),
    onWebStatus: callback => subscribe('stillvoice:web-status', callback),
    pc: () => ipcRenderer.invoke('stillvoice:pc'),
    systemSettings: (kind) => ipcRenderer.invoke('stillvoice:system-settings', kind),
    setFullscreen: (enabled) => ipcRenderer.invoke('stillvoice:fullscreen:set', enabled === true),
    lanEnabled: () => ipcRenderer.sendSync('stillvoice:lan:get') === true,
    restartForLan: (enabled) => ipcRenderer.invoke('stillvoice:lan:restart', enabled),
    speechAvailable: () => ipcRenderer.sendSync('stillvoice:speech:available') === true,
    transcribe: (wave) => {
      if (wave?.byteLength > 1024 * 1024) {
        return Promise.reject(new Error('This recording is too large. Try a shorter voice clip.'));
      }
      return ipcRenderer.invoke('stillvoice:speech:transcribe', wave);
    },
  }),
);
