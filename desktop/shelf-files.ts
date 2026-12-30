import { lstat, realpath, open, opendir } from 'node:fs/promises'
import {
  isAbsolute,
  extname,
  relative,
  resolve,
  basename,
  parse,
  join,
  sep,
} from 'node:path'
import { createHash } from 'node:crypto'
import { fromBufferPromise } from 'yauzl'
import { SaxesParser } from 'saxes'

const supported = new Set([
  'txt',
  'md',
  'csv',
  'log',
  'docx',
  'pptx',
  'xlsx',
  'png',
  'jpg',
  'jpeg',
  'webp',
  'gif',
  'pdf',
])
const pictures = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif'])
export const digest = (value: string | Buffer) =>
  createHash('sha256').update(value).digest('hex')
export const maxSource = 24 * 1024 * 1024
export type ShelfFile = {
  key: string
  name: string
  size: number
  at: number
  ext: string
}
function safeName(name: string) {
  return (
    !!name &&
    !name.startsWith('.') &&
    !/[/\\:\0\u0001-\u001F]/.test(name) &&
    !/(?:[ .]$|\u202e)/i.test(name) &&
    !/^(?:node_modules|windows|appdata|programdata|system volume information|\$recycle\.bin|desktop\.ini|credentials?|id_rsa|secrets?|~\$.*)$/i.test(
      name,
    )
  )
}
function local(folder: string) {
  if (
    !isAbsolute(folder) ||
    folder.startsWith('\\\\') ||
    folder.startsWith('//') ||
    resolve(folder) === parse(folder).root ||
    !safeName(basename(folder))
  )
    throw Error('请选择具体的本地项目目录，不能绑定整个磁盘或网络共享。')
}
async function direct(path: string, dir: boolean) {
  const s = await lstat(path)
  if (
    s.isSymbolicLink() ||
    (dir ? !s.isDirectory() : !s.isFile() || s.nlink !== 1) ||
    relative(path, await realpath(path))
  )
    throw Error('只支持普通目录和文件，已跳过链接。')
  return s
}
export async function safeRoot(folder: string) {
  local(folder)
  const root = resolve(folder)
  await direct(root, true)
  return root
}
function extension(filename: string) {
  return extname(filename).slice(1).toLowerCase()
}
export async function scanShelf(folder: string) {
  const root = await safeRoot(folder)
  const files: ShelfFile[] = []
  const queue = [root]
  let seen = 0,
    skipped = 0
  while (queue.length) {
    const dir = queue.shift()!
    try {
      await direct(dir, true)
      const stream = await opendir(dir)
      for await (const e of stream) {
        if (++seen > 6000 || files.length >= 1000)
          return { files, skipped, limited: true }
        if (!safeName(e.name) || e.isSymbolicLink() || e.name.startsWith('~$'))
          continue
        const full = join(dir, e.name)
        const name = relative(root, full)
        if (e.isDirectory()) {
          if (name.split(sep).length <= 5) queue.push(full)
          else skipped++
          continue
        }
        const ext = extension(name)
        if (!e.isFile() || !supported.has(ext)) continue
        try {
          const s = await direct(full, false)
          const key = digest(
            process.platform === 'win32' ? full.toLowerCase() : full,
          )
          files.push({
            key,
            name,
            size: s.size,
            at: Math.round(s.mtimeMs),
            ext,
          })
        } catch {
          skipped++
        }
      }
    } catch {
      skipped++
    }
  }
  return { files, skipped, limited: false }
}
export async function readShelf(folder: string, item: ShelfFile) {
  const root = await safeRoot(folder)
  const parts = item.name.split(/[/\\]/)
  const target = resolve(root, item.name)
  if (
    parts.length > 6 ||
    !parts.every(safeName) ||
    isAbsolute(item.name) ||
    !supported.has(extension(item.name)) ||
    relative(root, target).startsWith('..') ||
    isAbsolute(relative(root, target))
  )
    throw Error('这个文件不在已选择的项目目录内。')
  let dir = root
  for (const name of parts.slice(0, -1))
    await direct((dir = join(dir, name)), true)
  const expected = await direct(target, false)
  if (expected.size !== item.size || Math.round(expected.mtimeMs) !== item.at)
    throw Error('文件已更新，请刷新列表后重新查看。')
  if (expected.size > maxSource)
    throw Error('本机预览只支持 24 MiB 以内的文件。')
  const fd = await open(target, 'r')
  try {
    const s = await fd.stat()
    if (
      s.dev !== expected.dev ||
      s.ino !== expected.ino ||
      s.size !== expected.size ||
      s.mtimeMs !== expected.mtimeMs ||
      s.nlink !== 1
    )
      throw Error('文件发生变化，请重新打开。')
    await direct(target, false)
    const bytes = Buffer.alloc(s.size)
    let total = 0
    while (total < s.size) {
      const chunk = await fd.read(bytes, total, s.size - total, total)
      if (!chunk.bytesRead) throw Error('文件未读完，请刷新。')
      total += chunk.bytesRead
    }
    if ((await fd.stat()).mtimeMs !== s.mtimeMs)
      throw Error('文件已变化，请刷新。')
    return bytes
  } finally {
    await fd.close()
  }
}

export type Preview =
  | { kind: 'text'; text: string }
  | { kind: 'image'; src: string }
  | { kind: 'pdf'; bytes: Uint8Array }
function xmlText(
  xml: string,
  kind: 'word' | 'slide' | 'strings' | 'sheet',
  pool: string[],
) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw Error('不支持外部引用。')
  const parser = new SaxesParser({ xmlns: false })
  let tag = '',
    value = '',
    shared = false,
    cell = '',
    si = '',
    depth = 0
  let result = ''
  const append = (s: string) => {
    if (result.length < 140000) result += s.slice(0, 140000 - result.length)
  }
  const local = (base: string) => base.split(':').at(-1)!
  parser.on('opentag', (n) => {
    if (++depth > 96) throw Error('文档嵌套过深。')
    tag = local(n.name)
    if (tag === 'si') si = ''
    if (tag === 'c') {
      shared = n.attributes.t === 's'
      cell = ''
      value = ''
    }
    if (tag === 'v') value = ''
    if (tag === 'tab') append('\t')
    if (tag === 'br') append('\n')
  })
  const content = (text: string) => {
    if (tag === 't') {
      if (kind === 'strings') si += text.slice(0, 16000)
      else if (kind === 'sheet') cell += text
      else append(text)
    } else if (tag === 'v' && kind === 'sheet') value += text
  }
  parser.on('text', content)
  parser.on('cdata', content)
  parser.on('closetag', (n) => {
    depth--
    const word = local(n.name)
    if (word === 'p' || word === 'row') append('\n')
    if (word === 'tc') append('\t')
    if (kind === 'strings' && word === 'si' && pool.length < 50000)
      pool.push(si.slice(0, 16000))
    if (kind === 'sheet' && word === 'c')
      append((shared ? pool[Number(value)] || '' : cell || value) + '\t')
    tag = ''
  })
  parser.write(xml).close()
  return result.trim()
}
export async function documentPreview(
  ext: string,
  buffer: Buffer,
): Promise<Preview> {
  if (buffer.length > maxSource || !supported.has(ext))
    throw Error('超出本机预览范围。')
  if (ext === 'pdf') {
    if (!buffer.subarray(0, 6).toString().startsWith('%PDF-'))
      throw Error('无法识别 PDF。')
    return { kind: 'pdf', bytes: Uint8Array.from(buffer) }
  }
  if (pictures.has(ext)) {
    const type = ext === 'jpg' ? 'jpeg' : ext
    return {
      kind: 'image',
      src: 'data:image/' + type + ';base64,' + buffer.toString('base64'),
    }
  }
  if (['txt', 'md', 'csv', 'log'].includes(ext)) {
    const text = buffer.subarray(0, 350000).toString('utf8')
    return {
      kind: 'text',
      text:
        text.slice(0, 140000) +
        (text.length > 140000 || buffer.length > 350000
          ? '\n… 已截取部分内容。'
          : ''),
    }
  }
  const zip = await fromBufferPromise(buffer, {
    lazyEntries: true,
    validateEntrySizes: true,
    strictFileNames: true,
  })
  try {
    if (zip.entryCount > 2400) throw Error('Office 文档内部条目过多。')
    const files = new Map<string, string>()
    let total = 0
    for await (const entry of zip.eachEntry()) {
      const path = entry.fileName
      if (!(
        (ext === 'docx' && path === 'word/document.xml') ||
        (ext === 'xlsx' &&
          /^xl\/(sharedStrings|worksheets\/sheet\d{1,4})\.xml$/.test(path)) ||
        (ext === 'pptx' && /^ppt\/slides\/slide\d{1,4}\.xml$/.test(path))
      ))
        continue
      if (
        entry.uncompressedSize > 5 * 1024 * 1024 ||
        total + entry.uncompressedSize > 12 * 1024 * 1024 ||
        files.size > 120 ||
        entry.isEncrypted() ||
        files.has(path)
      )
        throw Error('文档过大、已加密或格式异常。')
      const stream = await zip.openReadStreamPromise(entry)
      const chunks: Buffer[] = []
      let length = 0
      for await (const bytes of stream) {
        length += bytes.length
        total += bytes.length
        if (length > entry.uncompressedSize || total > 12 * 1024 * 1024)
          throw Error('文档超过预览上限。')
        chunks.push(bytes)
      }
      files.set(path, Buffer.concat(chunks).toString('utf8'))
    }
    const pool: string[] = []
    const shared = files.get('xl/sharedStrings.xml')
    if (shared) xmlText(shared, 'strings', pool)
    files.delete('xl/sharedStrings.xml')
    const text: string[] = []
    for (const [path, xml] of [...files].sort(([a], [b]) =>
      a.localeCompare(b, 'en', { numeric: true }),
    )) {
      const n = path.match(/\d+/)?.[0]
      if (n) text.push(ext === 'xlsx' ? '工作表 ' + n : '幻灯片 ' + n)
      text.push(
        xmlText(
          xml,
          ext === 'xlsx' ? 'sheet' : ext === 'pptx' ? 'slide' : 'word',
          pool,
        ),
      )
      if (text.join('').length >= 140000) break
    }
    const out = text.join('\n\n').trim()
    if (!out) throw Error('未提取到可预览的文字。')
    return {
      kind: 'text',
      text:
        out.slice(0, 140000) +
        (out.length >= 140000 ? '\n… 已截取部分内容。' : ''),
    }
  } finally {
    zip.close()
  }
}
