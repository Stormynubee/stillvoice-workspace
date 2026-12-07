const { contextBridge, ipcRenderer } = require('electron');
const subscribe = (channel, callback) => {
  const listener = (_event, value) => callback(value);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
};

contextBridge.exposeInMainWorld('stillvoiceKiosk', Object.freeze({
  status: () => ipcRenderer.invoke('stillvoice:attendance:kiosk', 'kioskStatus'),
  begin: roll => ipcRenderer.invoke('stillvoice:attendance:kiosk', 'kioskBegin', { roll }),
  frame: (attemptId, width, height, data) => ipcRenderer.invoke('stillvoice:attendance:kiosk', 'kioskFrame', { attemptId, width, height, data }),
  cancel: attemptId => ipcRenderer.invoke('stillvoice:attendance:kiosk', 'kioskCancel', { attemptId }),
  onClose: callback => subscribe('stillvoice:attendance:kiosk-close', callback),
}));
