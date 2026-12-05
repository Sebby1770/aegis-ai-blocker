const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('aegisDesktop', Object.freeze({
  getStatus: () => ipcRenderer.invoke('aegis:get-status'),
  apply: (domains) => ipcRenderer.invoke('aegis:apply', domains),
  disable: () => ipcRenderer.invoke('aegis:disable'),
}))
