import { contextBridge, ipcRenderer } from 'electron'
import type { WidgetSummary } from '../src/domain/companion.ts'
if (process.isMainFrame)
  contextBridge.exposeInMainWorld('capsule', {
    act: (action: unknown) => {
      if (navigator.userActivation.isActive && typeof action === 'string')
        ipcRenderer.send('capsule:act', action)
    },
    watch: (fn: (summary: WidgetSummary | null, cloud: boolean) => void) => {
      if (typeof fn === 'function')
        ipcRenderer.on('capsule:state', (_, summary, cloud) =>
          fn(summary, cloud),
        )
    },
  })
