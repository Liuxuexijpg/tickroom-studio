import { constants } from 'node:fs'
import { access, lstat, open, readdir, realpath } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { z } from 'zod'
import { insightSchema } from '../../src/domain/backup.ts'
import {
  type NoteList,
  type NoteResult,
  type NoteText,
} from '../../src/domain/insightArchive.ts'
import {
  insightFile,
  noteDirectory,
  readExisting,
} from '../../shared/insightFiles.ts'

export type VaultPaths = { root?: string; directory?: string }
export type Access = { canBrowse: boolean; canWrite: boolean }
const validPart = (name: string) =>
  name.length > 0 &&
  name.length <= 255 &&
  !name.startsWith('.') &&
  !/[\\/:\0-\x1f\x7f]/.test(name) &&
  !/[. ]$/.test(name)
export const relativeMarkdown = z
  .string()
  .min(4)
  .max(1024)
  .refine((file) => {
    const parts = file.split('/')
    return parts.length <= 25 && parts.every(validPart) && /\.md$/i.test(file)
  })
export const fileRequest = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('info') }),
  z.strictObject({ kind: z.literal('list') }),
  z.strictObject({ kind: z.literal('read'), file: relativeMarkdown }),
  z.strictObject({
    kind: z.literal('note'),
    item: insightSchema,
    write: z.boolean(),
  }),
])
export type FileRequest = z.infer<typeof fileRequest>
export type FileResponse = {
  info: Access
  list: NoteList
  read: NoteText
  note: NoteResult
}
export type FileCall = <R extends FileRequest>(
  r: R,
) => Promise<FileResponse[R['kind']]>

// Only server configuration supplies an absolute root. On Linux keep a handle
// to every ancestor while descending so a replaced directory cannot redirect
// a lookup outside the mount between the check and the read.
async function directory<T>(
  path: string,
  run: (dir: string) => Promise<T>,
): Promise<T> {
  const stat = await lstat(path)
  if (!stat.isDirectory() || stat.isSymbolicLink())
    throw Error('Invalid directory')
  if (process.platform !== 'linux') return run(path)
  const handle = await open(
    path,
    constants.O_DIRECTORY | constants.O_RDONLY | constants.O_NOFOLLOW,
  )
  try {
    const held = await handle.stat()
    if (held.ino !== stat.ino || held.dev !== stat.dev)
      throw Error('Directory changed')
    return await run('/proc/self/fd/' + handle.fd)
  } finally {
    await handle.close()
  }
}
async function rootPath(input?: string) {
  if (!input || !isAbsolute(input)) throw Error('No vault')
  const root = resolve(input)
  if (
    root === resolve(root, '..') ||
    relative(root, await realpath(root)) ||
    !(await lstat(root)).isDirectory()
  )
    throw Error('Invalid vault')
  await access(root, constants.R_OK | constants.X_OK)
  return root
}
async function list(root: string): Promise<NoteList> {
  const files: string[] = []
  let visited = 0,
    bytes = 0,
    truncated = false
  async function walk(
    path: string,
    prefix: string,
    depth: number,
  ): Promise<void> {
    if (depth > 24) {
      truncated = true
      return
    }
    await directory(path, async (dir) => {
      for (const entry of await readdir(dir, { withFileTypes: true })) {
        if (++visited > 20000 || files.length >= 5000 || bytes >= 2_000_000) {
          truncated = true
          break
        }
        if (!validPart(entry.name) || entry.isSymbolicLink()) continue
        const file = prefix + entry.name
        const here = join(dir, entry.name)
        if (file.length > 1024) {
          truncated = true
          continue
        }
        if (entry.isDirectory()) {
          await walk(here, file + '/', depth + 1).catch(() => {
            truncated = true
          })
        } else if (entry.isFile() && /\.md$/i.test(file)) {
          const stat = await lstat(here).catch(() => undefined)
          if (!stat?.isFile() || stat.nlink !== 1) continue
          files.push(file)
          bytes += Buffer.byteLength(file)
        }
      }
    })
  }
  await walk(root, '', 0)
  return {
    files: files.sort(new Intl.Collator('zh-CN', { numeric: true }).compare),
    truncated,
  }
}
async function read(root: string, file: string): Promise<NoteText> {
  const parts = relativeMarkdown.parse(file).split('/')
  async function descend(path: string, i: number): Promise<NoteText> {
    return directory(path, async (dir) => {
      const here = join(dir, parts[i])
      if (i < parts.length - 1) return descend(here, i + 1)
      const result = await readExisting(here)
      if (!result || result.raw.includes('\0'))
        throw Error('Unreadable document')
      return {
        body: result.raw.replace(/^\uFEFF/, ''),
        modified: result.stat.mtimeMs,
      }
    })
  }
  return descend(root, 0)
}
export function localFiles({ root, directory: output }: VaultPaths): FileCall {
  async function call(r: FileRequest) {
    switch (r.kind) {
      case 'info':
        return {
          canBrowse: await rootPath(root).then(
            () => true,
            () => false,
          ),
          canWrite:
            !!output &&
            (await noteDirectory(output).then(
              () => true,
              () => false,
            )),
        }
      case 'list':
        return list(await rootPath(root))
      case 'read':
        return read(await rootPath(root), r.file)
      case 'note':
        if (!output) throw Error('No output')
        return insightFile(output, r.item, r.write)
    }
  }
  return call as FileCall
}
