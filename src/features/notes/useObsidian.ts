import { useEffect } from 'react'
import {
  insightFolder,
  noteMessages,
  type InspectRequest,
  type NoteConnection,
  type NoteResult,
} from '../../domain/insightArchive'
import { unwrap } from '../../domain/desktop'
import type { Insight } from '../../domain/model'
import { vaultName } from '../../domain/obsidian'
import { api, cloud, useCloud } from '../../store/cloud'
import {
  desktop,
  useStorage,
  useWorkspace,
  notify,
  useUI,
} from '../../store/workspace'
import { receiveNotes, useNoteFiles, setVaultIndex } from '../../store/vault'

export function useObsidianConnection() {
  const owner = useCloud((s) => (s.account === 1 ? s.identity : undefined))
  const preview = useWorkspace((s) => !!s.preview)
  const root = useStorage((s) => s.info?.vaultRoot)
  useEffect(
    () =>
      useNoteFiles.subscribe((state, previous) => {
        const file = state.delivery
        if (
          !file ||
          file === previous.delivery ||
          useWorkspace.getState().preview ||
          useUI.getState().undo
        )
          return
        const current = useWorkspace
          .getState()
          .data.insights?.find((i) => i.id === file.id)
        if (current?.obsidian?.request === file.request)
          notify('已存入灵感库 · ' + noteMessages[file.result.status])
      }),
    [],
  )
  useEffect(() => {
    useNoteFiles.setState({
      connection: undefined,
      deviceVault: undefined,
      receipts: new Map(),
    })
    setVaultIndex(null)
    if (preview) return
    if (desktop && root) {
      useNoteFiles.setState({
        connection: {
          configured: true,
          available: true,
          canWrite: true,
          canAppend: true,
          canBrowse: false,
          folder: insightFolder,
          vault: vaultName(root),
        },
      })
      return
    }
    if (!owner || !cloud) return
    // Store only whether this owner previously had sync enabled on this
    // device. This gives offline edits the same default without caching files.
    const key = 'tickroom.obsidian.writable.' + owner
    try {
      useNoteFiles.setState({
        deviceVault:
          localStorage.getItem('tickroom.obsidian.name.' + owner) || undefined,
      })
    } catch {
      /* optional */
    }
    const offline: NoteConnection = {
      configured: true,
      available: false,
      canWrite: true,
      canBrowse: false,
      folder: insightFolder,
    }
    try {
      if (localStorage.getItem(key) === '1')
        useNoteFiles.setState({ connection: offline })
    } catch {
      /* optional */
    }
    let active = true
    let loading = false
    async function refresh() {
      if (loading || document.hidden) return
      loading = true
      try {
        const info = await api<NoteConnection>('obsidian')
        if (!active) return
        try {
          if (info.canWrite) localStorage.setItem(key, '1')
          else if (!info.configured || info.available)
            localStorage.removeItem(key)
        } catch {
          /* optional */
        }
        const old = useNoteFiles.getState().connection
        useNoteFiles.setState({
          connection:
            info.configured && !info.available && old?.canWrite
              ? { ...info, canWrite: true }
              : info,
        })
      } catch {
        if (active) {
          const old = useNoteFiles.getState().connection
          if (old)
            useNoteFiles.setState({ connection: { ...old, available: false } })
        }
      } finally {
        loading = false
      }
    }
    void refresh()
    window.addEventListener('online', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      active = false
      window.removeEventListener('online', refresh)
      document.removeEventListener('visibilitychange', refresh)
      useNoteFiles.setState({
        connection: undefined,
        deviceVault: undefined,
        receipts: new Map(),
      })
      setVaultIndex(null)
    }
  }, [owner, root, preview])
}
export function useNoteAccess() {
  const connection = useNoteFiles((s) => s.connection)
  const preview = useWorkspace((s) => !!s.preview)
  const owner = useCloud((s) => s.account === 1)
  return !preview && (!cloud || owner) && connection?.configured
    ? connection
    : undefined
}
export function useDeviceVault() {
  const connection = useNoteAccess()
  const alias = useNoteFiles((s) => s.deviceVault)
  return connection ? alias || connection.vault : undefined
}
export function setDeviceVault(name: string) {
  const owner = useCloud.getState().identity
  if (!owner || useCloud.getState().account !== 1) return
  try {
    if (name) localStorage.setItem('tickroom.obsidian.name.' + owner, name)
    else localStorage.removeItem('tickroom.obsidian.name.' + owner)
  } catch {
    /* in-memory fallback */
  }
  useNoteFiles.setState({ deviceVault: name || undefined })
}
export async function checkNote(
  i: Insight,
  action: InspectRequest['action'],
): Promise<NoteResult> {
  const { preview } = useWorkspace.getState()
  const identity = useCloud.getState().identity
  if (
    !i.obsidian?.enabled ||
    preview ||
    (!desktop && (!cloud || useCloud.getState().account !== 1))
  )
    return { status: 'changed' }
  const message = { id: i.id, request: i.obsidian.request, action }
  let result: NoteResult
  try {
    result = desktop
      ? unwrap(await desktop.insightFile(message))
      : await api<NoteResult>('obsidian/note', 'POST', message)
  } catch {
    result = { status: 'unavailable' }
  }
  if (
    useCloud.getState().identity !== identity ||
    useWorkspace.getState().preview
  )
    return { status: 'changed' }
  const current = useWorkspace
    .getState()
    .data.insights?.find((row) => row.id === i.id)
  if (current?.obsidian?.request !== message.request)
    return { status: 'changed' }
  receiveNotes([{ ...message, result }], action === 'write')
  return result
}
