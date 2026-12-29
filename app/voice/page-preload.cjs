const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('voice', {
  say: (what, body) => ipcRenderer.send('voice', what, body),
  on: (f) => ipcRenderer.on('voice', (_, m) => f(m)),
})
