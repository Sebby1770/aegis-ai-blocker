const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld(
  'aegisDesktop',
  Object.freeze({
    getStatus: () => ipcRenderer.invoke('aegis:get-status'),
    checkSites: (names) => ipcRenderer.invoke('aegis:check-sites', names),
    apply: (domains, revision) =>
      ipcRenderer.invoke('aegis:apply', domains, revision),
    disable: (revision) => ipcRenderer.invoke('aegis:disable', revision),
  }),
)
