import { ipcRenderer, type IpcRendererEvent } from 'electron'
import type { Assistant } from '../src/domain/agent.ts'
import type { DeskQuery, OnDeskRequest } from '../src/domain/companion.ts'

// Only main can initiate a request. Never expose ipcRenderer, caller-selected
// channels or the local database to a personal cloud page.
export function deskReceiver(identity: () => string): OnDeskRequest {
  return (reply, reset) => {
    const pending = new Map<string, string>()
    const clear = (_: IpcRendererEvent, client?: Assistant) => {
      pending.clear()
      reset(client)
    }
    const ready = (_: IpcRendererEvent, ticket: string) => {
      if (pending.size >= 16) pending.clear()
      const owner = identity()
      pending.set(ticket, owner)
      ipcRenderer.send('companion:ready', ticket, owner)
    }
    const call = async (
      _: IpcRendererEvent,
      ticket: string,
      request: DeskQuery,
    ) => {
      const owner = pending.get(ticket)
      pending.delete(ticket)
      if (!owner || owner !== identity()) return
      try {
        const result = await reply(request)
        if (identity() === owner)
          ipcRenderer.send('companion:answer', ticket, owner, result)
      } catch {
        ipcRenderer.send('companion:answer', ticket, owner, {
          ok: false,
          error: '请在刻间检查工作区。',
        })
      }
    }
    ipcRenderer.on('companion:offer', ready)
    ipcRenderer.on('companion:call', call)
    ipcRenderer.on('companion:reset', clear)
    return () => {
      pending.clear()
      ipcRenderer.removeListener('companion:offer', ready)
      ipcRenderer.removeListener('companion:call', call)
      ipcRenderer.removeListener('companion:reset', clear)
    }
  }
}
