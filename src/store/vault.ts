import type { NoteConnection, NoteReceipt } from '../domain/insightArchive'
import { create } from 'zustand'
import type { VaultIndex } from '../domain/obsidian'

// Keep the directory listing in memory only, outside the persisted workspace.
export const useVaultIndex = create<{ index: VaultIndex | null }>(() => ({
  index: null,
}))
export const setVaultIndex = (index: VaultIndex | null) =>
  useVaultIndex.setState({ index })

// File summaries are session-only. File bodies and external reflections stay
// in their reader/editor and are discarded when that UI closes.
export const useNoteFiles = create<{
  connection?: NoteConnection
  deviceVault?: string
  receipts: Map<string, NoteReceipt>
  delivery?: NoteReceipt
}>(() => ({ receipts: new Map() }))
export function receiveNotes(entries?: NoteReceipt[], announce = false) {
  if (!entries?.length) return
  const receipts = new Map(useNoteFiles.getState().receipts)
  for (const {
    id,
    request,
    result: { file, status },
  } of entries) {
    receipts.set(id, { id, request, result: { file, status } })
  }
  const last =
    entries.find((e) => !['current', 'saved'].includes(e.result.status)) ||
    entries.at(-1)!
  useNoteFiles.setState({
    receipts,
    ...(announce ? { delivery: receipts.get(last.id) } : {}),
  })
}
