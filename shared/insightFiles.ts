import { createHash, randomUUID } from 'node:crypto'
import { constants as flags, type Stats } from 'node:fs'
import {
  access,
  link,
  lstat,
  open,
  realpath,
  rename,
  unlink,
} from 'node:fs/promises'
import { basename, isAbsolute, join, relative, resolve } from 'node:path'
import type { Insight } from '../src/domain/model.ts'
import {
  insightBody,
  insightFolder,
  noteName,
  thoughtHeader,
  type NoteResult,
} from '../src/domain/insightArchive.ts'

// Node-only file access shared by the desktop main process and personal server.
// The supplied directory is the *dedicated* insight folder, never a client path.
export const maxBytes = 1024 * 1024
export const digest = (value: string | Buffer) =>
  createHash('sha256').update(value).digest('hex')
const normalize = (text: string) => text.replace(/\r\n?/g, '\n')
const thought = (text: string) => normalize(text).trim()
export const sameFile = (a: Stats, b: Stats) =>
  a.dev === b.dev &&
  a.ino === b.ino &&
  a.ctimeMs === b.ctimeMs &&
  a.mtimeMs === b.mtimeMs &&
  a.size === b.size
const isMissing = (e: unknown) =>
  (e as NodeJS.ErrnoException)?.code === 'ENOENT'

export async function noteDirectory(folder: string) {
  if (!isAbsolute(folder) || resolve(folder) === resolve(folder, '..'))
    throw Error('Invalid archive folder')
  const path = resolve(folder)
  const stat = await lstat(path)
  if (
    !stat.isDirectory() ||
    stat.isSymbolicLink() ||
    relative(path, await realpath(path))
  )
    throw Error('Archive folder moved')
  await access(path, flags.R_OK | flags.W_OK)
  return path
}

export async function readExisting(path: string) {
  const seen = await lstat(path).catch((e) => {
    if (isMissing(e)) return
    throw e
  })
  if (!seen) return
  if (
    !seen.isFile() ||
    seen.isSymbolicLink() ||
    seen.nlink !== 1 ||
    seen.size > maxBytes
  )
    throw Error('Not a managed note')
  const fd = await open(
    path,
    flags.O_RDONLY | (flags.O_NOFOLLOW || 0) | (flags.O_NONBLOCK || 0),
  )
  try {
    const stat = await fd.stat()
    if (!sameFile(seen, stat) || !stat.isFile() || stat.nlink !== 1)
      throw Error('Note changed')
    const buffer = Buffer.alloc(stat.size)
    let offset = 0
    while (offset < buffer.length) {
      const { bytesRead } = await fd.read(
        buffer,
        offset,
        buffer.length - offset,
        offset,
      )
      if (!bytesRead) throw Error('Incomplete note')
      offset += bytesRead
    }
    if (!sameFile(stat, await fd.stat())) throw Error('Note changed')
    const raw = new TextDecoder('utf-8', {
      fatal: true,
      ignoreBOM: true,
    }).decode(buffer)
    return { stat, raw, version: digest(buffer) }
  } finally {
    await fd.close()
  }
}

function readSections(raw: string, key: string) {
  const plain = normalize(raw)
  const token = '\n\n<!-- tickroom:v1 ' + key + ' '
  const start = plain.indexOf(token)
  if (start < 0) return
  const rest = plain.slice(start + token.length)
  const end = ' -->\n\n' + thoughtHeader
  const values = rest.slice(0, 129)
  if (!/^[a-f0-9]{64} [a-f0-9]{64}$/.test(values) || !rest.startsWith(end, 129))
    return
  const [managed, baseline] = values.split(' ')
  const body = plain.slice(0, start)
  const tail = rest.slice(129 + end.length)
  if (digest(body) !== managed || (tail && !tail.startsWith('\n'))) return
  return { body, baseline, tail, reflection: thought(tail) }
}

async function commitFile(
  dir: string,
  path: string,
  text: string,
  before?: Awaited<ReturnType<typeof readExisting>>,
) {
  const temp = join(dir, '.syncthing.tickroom-' + randomUUID() + '.tmp')
  const fd = await open(temp, 'wx', 0o600)
  let staged = true
  try {
    try {
      await fd.writeFile(text, 'utf8')
      await fd.sync()
    } finally {
      await fd.close()
    }
    if ((await noteDirectory(dir)) !== dir) throw Error('Folder changed')
    if (before) {
      // Syncthing and Obsidian can both replace the file while we are writing.
      const now = await readExisting(path)
      if (
        !now ||
        now.version !== before.version ||
        !sameFile(now.stat, before.stat)
      )
        return false
      await rename(temp, path)
      staged = false
    } else {
      // Exclusive publication: a concurrent new file must never be overwritten.
      try {
        await link(temp, path)
      } catch (e) {
        if ((e as NodeJS.ErrnoException)?.code === 'EEXIST') return false
        throw e
      }
    }
    return true
  } finally {
    if (staged) await unlink(temp).catch(() => {})
  }
}

async function processNote(
  directory: string,
  item: Insight,
  write: boolean,
): Promise<NoteResult> {
  if (!item.obsidian || (write && !item.obsidian.enabled))
    return { status: 'changed' }
  const dir = await noteDirectory(directory)
  const key = digest('tickroom-insight-v1:' + item.id).slice(0, 24)
  const name = noteName(item) + ' · ' + key.slice(0, 12) + '.md'
  if (
    basename(name) !== name ||
    !/^\d{4}-\d{2}-\d{2} /.test(name) ||
    /[\\/:\x00-\x1f]/.test(name)
  )
    throw Error('Invalid note name')
  const file = insightFolder + '/' + name
  const path = join(dir, name)
  const body = insightBody(item)
  const mine = thought(item.reflection || '')
  const before = await readExisting(path)
  let tail = '\n\n' + mine + '\n'
  let baseline = digest(mine)
  let keptExternal = false
  if (before) {
    const previous = readSections(before.raw, key)
    if (!previous) return { status: 'edited', file }
    const theirs = previous.reflection
    if (theirs === mine) tail = previous.tail
    else if (
      digest(theirs) !== previous.baseline &&
      !(write && before.version === item.obsidian.merge)
    ) {
      // If the desk text alone changed we can still update it while preserving
      // *exactly* what was typed beneath the reflection heading in Obsidian.
      if (!write || baseline !== previous.baseline || previous.body === body) {
        return {
          status: baseline === previous.baseline ? 'reflection' : 'conflict',
          file,
          ...(!write && theirs.length <= 6000
            ? { external: theirs, version: before.version }
            : {}),
        }
      }
      keptExternal = true
      tail = previous.tail
      baseline = previous.baseline
    }
    if (
      previous.body === body &&
      theirs === mine &&
      previous.baseline === digest(mine)
    )
      return { status: 'current', file }
  }
  if (!write) return { status: before ? 'pending' : 'missing', file }
  let text =
    body +
    '\n\n<!-- tickroom:v1 ' +
    key +
    ' ' +
    digest(body) +
    ' ' +
    baseline +
    ' -->\n\n' +
    thoughtHeader +
    tail
  if (before?.raw.includes('\r\n')) text = text.replaceAll('\n', '\r\n')
  if (Buffer.byteLength(text) > maxBytes) return { status: 'oversize', file }
  if (!(await commitFile(dir, path, text, before)))
    return { status: 'changed', file }
  return { status: keptExternal ? 'reflection' : 'saved', file }
}

// Serialize writes from this process; external edits are checked separately.
let queue: Promise<unknown> = Promise.resolve()
export function insightFile(
  directory: string,
  item: Insight,
  write: boolean,
): Promise<NoteResult> {
  return serializeNote(() => processNote(directory, item, write))
}

export function serializeNote(
  work: () => Promise<NoteResult>,
): Promise<NoteResult> {
  return serializeVault(work).catch((): NoteResult => ({
    status: 'unavailable',
  }))
}
export function serializeVault<T>(work: () => Promise<T>): Promise<T> {
  const job = queue.then(work)
  queue = job.then(
    () => {},
    () => {},
  )
  return job
}
