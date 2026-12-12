import {
  validVault,
  validNoteFile,
  openVaultUrl,
  noteUrl,
} from '../src/domain/obsidian.ts'

export function safeObsidianUrl(link: string) {
  const u = new URL(link)
  const vault = u.searchParams.get('vault') || ''
  const file = u.searchParams.get('file') || ''
  if (
    u.protocol !== 'obsidian:' ||
    !['open', 'new'].includes(u.host) ||
    u.username ||
    u.password ||
    u.hash ||
    u.pathname ||
    !validVault(vault) ||
    [...u.searchParams.keys()].some(
      (k) =>
        !['vault', 'file'].includes(k) || u.searchParams.getAll(k).length !== 1,
    )
  )
    throw Error('无法打开此笔记链接。')
  if (!file && u.host === 'open') return openVaultUrl(vault)
  if (!validNoteFile(file)) throw Error('请检查笔记路径。')
  return noteUrl({ vault, file }, u.host === 'open' ? 'open' : 'new')
}
