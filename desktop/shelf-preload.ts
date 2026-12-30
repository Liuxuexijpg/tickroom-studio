import { contextBridge, ipcRenderer } from 'electron'
if (process.isMainFrame)
  contextBridge.exposeInMainWorld('fileDesk', {
    send: (query: unknown) => ipcRenderer.invoke('shelf:local-command', query),
  })
