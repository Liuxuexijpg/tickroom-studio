// Narrow, main-frame-only actions for a desktop cloud window. No access to
// filesystem, scanner, local data or arbitrary IPC. Native side checks sender,
// exact origin and focus. Changing the startup destination requires a native prompt.
import { deskReceiver } from './deskPreload.ts'
import type { DayAction } from '../src/domain/runtime.ts'
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
let currentIdentity = () => ''
let onAction: ((action: DayAction) => void) | undefined
let pending: DayAction | undefined
if (process.isMainFrame)
  ipcRenderer.on('desk:today', (_e, action: DayAction) => {
    if (onAction) onAction(action)
    else pending = action
  })
if (process.isMainFrame)
  contextBridge.exposeInMainWorld('tickroomInbox', {
    projectFiles: (input: unknown) =>
      navigator.userActivation.isActive
        ? ipcRenderer
            .invoke('desk:files', currentIdentity(), input)
            .catch(() => false)
        : Promise.resolve(false),
    onDeskRequest: deskReceiver(() => currentIdentity()),
    status: (identity: string) => ipcRenderer.invoke('desk:status', identity),
    remember: (identity: string) =>
      navigator.userActivation.isActive
        ? ipcRenderer.invoke('desk:remember', identity)
        : Promise.resolve(false),
    open: (what: string) =>
      navigator.userActivation.isActive &&
      ['studio', 'settings', 'workCapture'].includes(what)
        ? ipcRenderer
            .invoke('desk:open', what, currentIdentity())
            .catch(() => false)
        : Promise.resolve(false),
    onToday: (fn: (a: DayAction) => void) => {
      onAction = fn
      if (pending) {
        const action = pending
        pending = undefined
        fn(action)
      }
      return () => {
        onAction = undefined
      }
    },
    listen(receive: (value: unknown) => boolean, identity: () => string) {
      if (typeof receive !== 'function') throw Error('Expected receiver')
      if (typeof identity !== 'function') return () => {}
      currentIdentity = identity
      let offer: { ticket: string; owner: string } | undefined
      const ready = (_: IpcRendererEvent, ticket: string) => {
        offer = { ticket, owner: identity() }
        ipcRenderer.send('work:inbox-ready', ticket, offer.owner)
      }
      const deliver = (_: IpcRendererEvent, ticket: string, batch: unknown) => {
        let accepted = false
        try {
          if (
            offer?.ticket === ticket &&
            offer.owner &&
            offer.owner === identity()
          )
            accepted = receive(batch) === true
          offer = undefined
        } finally {
          ipcRenderer.send('work:received', ticket, accepted)
        }
      }
      ipcRenderer.on('work:offer', ready)
      ipcRenderer.on('work:delivery', deliver)
      return () => {
        currentIdentity = () => ''
        void ipcRenderer.invoke('desk:close-files').catch(() => {})
        ipcRenderer.removeListener('work:offer', ready)
        ipcRenderer.removeListener('work:delivery', deliver)
      }
    },
  })
