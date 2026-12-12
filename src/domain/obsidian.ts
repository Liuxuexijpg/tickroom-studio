import type { ObsidianNote } from './model.ts'

const invalid = /[\u0000-\u001f\u007f]/u
export function validVault(vault: string) {
  return (
    !!vault.trim() &&
    vault === vault.trim() &&
    !invalid.test(vault) &&
    !/[\\/:]/.test(vault) &&
    !['.', '..'].includes(vault)
  )
}
export function vaultName(value: string) {
  const name =
    value
      .trim()
      .replace(/^"|"$/g, '')
      .split(/[\\/]+/)
      .filter(Boolean)
      .pop() || ''
  return validVault(name) ? name : ''
}
export function validNoteFile(file: string) {
  const [path] = file.split('#')
  return (
    !!path.trim() &&
    !invalid.test(file) &&
    !/[\\:]/.test(file) &&
    path.split('/').every((part) => part.trim() && !part.startsWith('.'))
  )
}
export function validNote(note: ObsidianNote) {
  return validVault(note.vault) && validNoteFile(note.file)
}
export function parseNoteUrl(text: string): ObsidianNote | null {
  try {
    const url = new URL(text.trim())
    if (
      url.protocol !== 'obsidian:' ||
      url.host !== 'open' ||
      url.username ||
      url.password ||
      url.hash ||
      !['', '/'].includes(url.pathname)
    )
      return null
    const params = url.searchParams
    if (
      [...params.keys()].some(
        (key) => !['file', 'vault', 'paneType'].includes(key),
      ) ||
      params.getAll('vault').length !== 1 ||
      params.getAll('file').length !== 1
    )
      return null
    const note = { vault: params.get('vault')!, file: params.get('file')! }
    return validNote(note) ? note : null
  } catch {
    return null
  }
}
export function noteUrl(note: ObsidianNote, action: 'open' | 'new' = 'open') {
  if (!validNote(note)) return ''
  return (
    'obsidian://' +
    action +
    '?vault=' +
    encodeURIComponent(note.vault) +
    '&file=' +
    encodeURIComponent(note.file)
  )
}
export function openVaultUrl(vault: string) {
  return validVault(vault)
    ? 'obsidian://open?vault=' + encodeURIComponent(vault)
    : ''
}
export function noteTitle(file: string) {
  return file.split('#')[0].split('/').at(-1)!.replace(/\.md$/i, '')
}
export interface VaultIndex {
  vault: string
  files: string[]
}
export function indexNotes(paths: Iterable<string>): VaultIndex | null {
  let vault = ''
  const files = new Set<string>()
  for (const path of paths) {
    const split = path.indexOf('/')
    if (split < 1) continue
    const folder = path.slice(0, split),
      file = path.slice(split + 1)
    if (
      !validVault(folder) ||
      !validNoteFile(file) ||
      !file.toLowerCase().endsWith('.md') ||
      file.includes('#')
    )
      continue
    if (vault && vault !== folder) return null
    vault = folder
    files.add(file)
  }
  if (!vault) return null
  return {
    vault,
    files: [...files].sort(
      new Intl.Collator('zh-CN', { numeric: true }).compare,
    ),
  }
}
