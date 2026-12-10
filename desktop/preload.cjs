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
    pcAction: (input) => ipcRenderer.invoke('stillvoice:pc-action', input),
    systemSettings: (kind) => ipcRenderer.invoke('stillvoice:system-settings', kind),
    setFullscreen: (enabled) => ipcRenderer.invoke('stillvoice:fullscreen:set', enabled === true),
    lanEnabled: () => ipcRenderer.sendSync('stillvoice:lan:get') === true,
    restartForLan: (enabled) => ipcRenderer.invoke('stillvoice:lan:restart', enabled),
    studyConfigure: (kind, input) => ipcRenderer.invoke('stillvoice:study:config', kind, input),
    studyAvailable: () => ipcRenderer.invoke('stillvoice:study:availability'),
    onStudyAvailability: callback => subscribe('stillvoice:study:availability', callback),
    onStudyRequest: callback => subscribe('stillvoice:study:request', callback),
    onStudyDisconnect: callback => subscribe('stillvoice:study:disconnect', callback),
    studyRespond: (ticket, result) => ipcRenderer.invoke('stillvoice:study:respond', ticket, result),
    studyPublish: (source, id, result) => ipcRenderer.invoke('stillvoice:study:publish', source, id, result),
    studyInterpret: text => ipcRenderer.invoke('stillvoice:study:interpret', text),
    attendance: (kind, input) => ipcRenderer.invoke('stillvoice:attendance', kind, input),
    companion: (kind, input) => ipcRenderer.invoke('stillvoice:companion', kind, input),
    companionNudge: input => ipcRenderer.invoke('stillvoice:companion:nudge', input),
    studyUsb: (kind, address) => ipcRenderer.invoke('stillvoice:study:usb', kind, address),
    voiceAvailable: () => ipcRenderer.invoke('stillvoice:voice:available'),
    privateCheckInAvailable: () => ipcRenderer.invoke('stillvoice:check-in:available'),
    voicePrepare: () => ipcRenderer.invoke('stillvoice:voice:prepare'),
    onVoiceSuspended: callback => subscribe('stillvoice:voice:suspended', callback),
    onScreenLock: callback => subscribe('stillvoice:screen-lock', callback),
    wakeAvailable: () => ipcRenderer.invoke('stillvoice:wake:available'),
    wakeStart: () => ipcRenderer.invoke('stillvoice:wake:start'),
    wakeFeed: (id, audio) => {
      if (!Number.isSafeInteger(id) || !(audio instanceof ArrayBuffer) || audio.byteLength !== 8192) {
        return Promise.reject(new Error('Invalid wake phrase audio block.'));
      }
      return ipcRenderer.invoke('stillvoice:wake:feed', id, audio);
    },
    wakeStop: id => ipcRenderer.invoke('stillvoice:wake:stop', id),
    voiceRecognize: audio => {
      if (!(audio instanceof ArrayBuffer) || audio.byteLength > 262_144) {
        return Promise.reject(new Error('Use a voice clip shorter than eight seconds.'));
      }
      return ipcRenderer.invoke('stillvoice:voice:recognize', audio);
    },
    voiceCancel: () => ipcRenderer.invoke('stillvoice:voice:cancel'),
    terminalAvailable: () => ipcRenderer.invoke('stillvoice:terminal:available'),
    terminalOpen: ({ cols, rows, pickFolder }) => ipcRenderer.invoke('stillvoice:terminal:open', { cols, rows, pickFolder }),
    terminalAttach: id => ipcRenderer.invoke('stillvoice:terminal:attach', id),
    terminalWrite: (id, data) => {
      if (typeof data !== 'string' || data.length > 16384) return Promise.reject(new Error('Invalid terminal input size.'));
      return ipcRenderer.invoke('stillvoice:terminal:write', id, data);
    },
    terminalResize: (id, cols, rows) => ipcRenderer.invoke('stillvoice:terminal:resize', id, cols, rows),
    terminalAck: (id, sequence) => ipcRenderer.invoke('stillvoice:terminal:ack', id, sequence),
    terminalClose: id => ipcRenderer.invoke('stillvoice:terminal:close', id),
    openSystemTerminal: () => ipcRenderer.invoke('stillvoice:terminal:system'),
    onTerminalEvent: callback => subscribe('stillvoice:terminal:event', callback),
    affectStatus: () => ipcRenderer.invoke('stillvoice:affect:status'),
    affectPrepare: (modality) => ipcRenderer.invoke('stillvoice:affect:prepare', modality),
    affectStepRppg: (buffer, dt) => {
      if (!(buffer instanceof ArrayBuffer) || buffer.byteLength !== 15552 || typeof dt !== 'number') {
        return Promise.reject(new Error('Invalid pulse frame.'));
      }
      return ipcRenderer.invoke('stillvoice:affect:rppg', buffer, dt);
    },
    affectInferFace: (buffer) => {
      if (!(buffer instanceof ArrayBuffer) || buffer.byteLength !== 602112) {
        return Promise.reject(new Error('Invalid expression frame.'));
      }
      return ipcRenderer.invoke('stillvoice:affect:face', buffer);
    },
    affectInferVoice: (buffer) => {
      if (!(buffer instanceof ArrayBuffer) || buffer.byteLength > 256000 || buffer.byteLength < 19200) {
        return Promise.reject(new Error('Invalid voice tone clip.'));
      }
      return ipcRenderer.invoke('stillvoice:affect:voice', buffer);
    },
    affectReset: (modality) => ipcRenderer.invoke('stillvoice:affect:reset', modality),
    affectStop: () => ipcRenderer.invoke('stillvoice:affect:stop'),
    speechAvailable: () => ipcRenderer.sendSync('stillvoice:speech:available') === true,
    transcribe: (wave) => {
      if (wave?.byteLength > 1024 * 1024) {
        return Promise.reject(new Error('This recording is too large. Try a shorter voice clip.'));
      }
      return ipcRenderer.invoke('stillvoice:speech:transcribe', wave);
    },
  }),
);
