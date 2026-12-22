import { constants } from 'node:fs'
import { access, lstat, open, realpath } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve } from 'node:path'
import type { Insight } from '../src/domain/model.ts'
import {
  relativeMarkdown,
  appendContent,
  type AppendPreview,
  type NoteResult,
} from '../src/domain/insightArchive.ts'
import {
  readExisting,
  serializeNote,
  maxBytes,
  digest,
  sameFile,
} from './insightFiles.ts'

// Only host configuration supplies an absolute root. On Linux keep a handle
// to every ancestor while descending so a replaced directory cannot redirect
// a lookup outside the mount between the check and the read.
export async function directory<T>(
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
export async function rootPath(input?: string) {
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

type Existing = NonNullable<Awaited<ReturnType<typeof readExisting>>>
export async function withNote<T>(
  root: string,
  file: string,
  run: (path: string, source: Existing) => Promise<T>,
): Promise<T> {
  const parts = relativeMarkdown.parse(file).split('/')
  async function descend(path: string, i: number): Promise<T> {
    return directory(path, async (dir) => {
      const here = join(dir, parts[i])
      if (i < parts.length - 1) return descend(here, i + 1)
      const result = await readExisting(here)
      if (!result || result.raw.includes('\0'))
        throw Error('Unreadable document')
      return run(here, result)
    })
  }
  return descend(await rootPath(root), 0)
}
const versionFor = (file: string, existing: Existing) =>
  digest(
    [file, existing.stat.dev, existing.stat.ino, existing.version].join('\0'),
  )
export function previewNote(
  root: string,
  file: string,
): Promise<AppendPreview> {
  return withNote(root, file, async (path, source) => {
    await access(path, constants.W_OK)
    const text = source.raw.replace(/^\uFEFF/, '')
    return {
      file,
      version: versionFor(file, source),
      tail: Array.from(text.slice(-640)).slice(-320).join(''),
    }
  })
}

// Never create or truncate the destination. All existing bytes, including BOM,
// front matter and text written by other apps, stay outside the write.
export function appendNote(
  root: string,
  file: string,
  version: string,
  item: Insight,
): Promise<NoteResult> {
  return serializeNote(() =>
    withNote<NoteResult>(root, file, async (path, source) => {
      if (item.obsidian?.enabled || item.obsidian?.target !== file)
        return { status: 'changed' }
      const body = appendContent(item)
      const stamp =
        '<!-- tickroom-append:v1 ' + digest(item.id + '\0' + body) + ' -->'
      if (source.raw.includes(stamp)) return { status: 'duplicate', file }
      if (versionFor(file, source) !== version)
        return { status: 'changed', file }
      const br = source.raw.includes('\r\n') ? '\r\n' : '\n'
      const prefix =
        source.raw.length === 0 ||
        source.raw === '\uFEFF' ||
        source.raw.endsWith(br + br)
          ? ''
          : source.raw.endsWith('\n')
            ? br
            : br + br
      const addition = prefix + body.replaceAll('\n', br) + br + br + stamp + br
      const bytes = Buffer.from(addition)
      if (bytes.length + source.stat.size > maxBytes)
        return { status: 'oversize', file }
      const fd = await open(
        path,
        constants.O_WRONLY |
          constants.O_APPEND |
          (constants.O_NOFOLLOW || 0) |
          (constants.O_NONBLOCK || 0),
      )
      try {
        const held = await fd.stat()
        if (
          !sameFile(source.stat, held) ||
          !held.isFile() ||
          held.nlink !== 1 ||
          !sameFile(held, await lstat(path))
        )
          return { status: 'changed', file }
        const written = await fd.write(bytes)
        await fd.sync()
        if (written.bytesWritten !== bytes.length)
          return { status: 'unavailable', file }
      } finally {
        await fd.close()
      }
      const verified = await readExisting(path)
      if (!verified?.raw.includes(stamp)) return { status: 'changed', file }
      return { status: 'appended', file }
    }),
  )
}
