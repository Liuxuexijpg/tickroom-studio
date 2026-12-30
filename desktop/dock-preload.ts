import { contextBridge, ipcRenderer } from 'electron'
if (process.isMainFrame && location.href === 'tickroom://app/dock.html') {
  contextBridge.exposeInMainWorld('dayDock', {
    act: (v: unknown) => {
      if (navigator.userActivation.isActive) ipcRenderer.send('dock:click', v)
    },
    watch: (fn: (data: unknown) => void) => {
      if (typeof fn !== 'function') return
      ipcRenderer.on('dock:data', (_, value) => fn(value))
      ipcRenderer.on('dock:busy', () => fn({ busy: true }))
    },
  })
}
