const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('arkitaHelp', Object.freeze({
  ready: () => ipcRenderer.invoke('schemka:help-ready'),
  displayed: (nonce, topic) => ipcRenderer.invoke('schemka:help-displayed', { nonce, topic }),
  select: (nonce, topic) => ipcRenderer.invoke('schemka:help-select', { nonce, topic }),
  action: (nonce, target) => ipcRenderer.invoke('schemka:help-child-action', { nonce, target }),
  close: () => ipcRenderer.invoke('schemka:help-child-close'),
  onState: callback => {
    if (typeof callback !== 'function') throw new TypeError('Expected callback');
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('schemka:help-state', listener);
    return () => ipcRenderer.removeListener('schemka:help-state', listener);
  },
}));
