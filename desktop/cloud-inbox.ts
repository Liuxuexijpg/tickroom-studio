// This preload is ONLY for the isolated personal-cloud window. It has no access
// to the local bridge. The page can accept a selected draft pushed by the main
// process but cannot request records or specify any IPC channel.
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
if (process.isMainFrame)
  contextBridge.exposeInMainWorld('tickroomInbox', {
    listen(receive: (value: unknown) => boolean) {
      if (typeof receive !== 'function') throw Error('Expected receiver')
      const ready = (_: IpcRendererEvent, ticket: string) =>
        ipcRenderer.send('work:inbox-ready', ticket)
      const deliver = (_: IpcRendererEvent, ticket: string, batch: unknown) => {
        let accepted = false
        try {
          accepted = receive(batch) === true
        } finally {
          ipcRenderer.send('work:received', ticket, accepted)
        }
      }
      ipcRenderer.on('work:offer', ready)
      ipcRenderer.on('work:delivery', deliver)
      return () => {
        ipcRenderer.removeListener('work:offer', ready)
        ipcRenderer.removeListener('work:delivery', deliver)
      }
    },
  })
