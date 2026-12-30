import { z } from 'zod'
import {
  existsSync,
  readFileSync,
  mkdirSync,
  lstatSync,
  realpathSync,
  writeFileSync,
  unlinkSync,
} from 'node:fs'
import { join, basename, relative } from 'node:path'
import { randomUUID } from 'node:crypto'
import {
  digest,
  documentPreview,
  scanShelf,
  readShelf,
  safeRoot,
  type ShelfFile,
} from './shelf-files.ts'
import { writeLocal } from './preferences.ts'

const word = z.string().trim().min(1).max(450)
const reference = z.strictObject({
  id: word,
  title: word,
  kind: z.enum(['project', 'stage', 'node', 'version']),
})
const group = z.strictObject({
  id: word,
  name: word,
  targets: z.array(reference).min(1).max(3000),
})
type Group = z.infer<typeof group>
const link = z.strictObject({
  id: z.uuid(),
  project: word,
  name: word,
  target: reference,
  key: z.string().regex(/^[0-9a-f]{64}$/),
  file: word,
  at: z.number(),
  copy: z.boolean(),
  hash: z.string().optional(),
  size: z.int(),
})
const book = z.strictObject({
  folders: z.record(z.string(), z.string()),
  links: z.array(link).max(8000),
})
const command = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('load') }),
  z.strictObject({ kind: z.literal('detach') }),
  z.strictObject({ kind: z.literal('inventory') }),
  z.strictObject({
    kind: z.literal('forget'),
    key: z.string().regex(/^[0-9a-f]{64}$/),
    value: z.string(),
  }),
  z.strictObject({ kind: z.literal('discard'), id: z.uuid() }),
  z.strictObject({ kind: z.literal('browse') }),
  z.strictObject({ kind: z.literal('preview'), key: z.string() }),
  z.strictObject({
    kind: z.literal('attach'),
    key: z.string(),
    target: z.string(),
  }),
  z.strictObject({ kind: z.literal('unlink'), id: z.uuid() }),
  z.strictObject({ kind: z.literal('copy'), id: z.uuid() }),
])
export const shelfInput = z.strictObject({
  project: word,
  groups: z.array(group).min(1).max(200),
})
export const shelfCommand = command
export const parseShelf = (raw: unknown) => {
  const input = shelfInput.parse(raw)
  const p = input.groups.find((p) => p.id === input.project)
  if (!p) throw Error('项目已变更。')
  return p
}
export class LocalShelf {
  private root: string
  private folderKey: string
  private p: Group
  private files = new Map<string, ShelfFile>()
  private index: string
  private bound = ''
  constructor(profile: string, scope: string, p: Group) {
    this.root = join(profile, 'project-files', digest(scope))
    this.p = p
    this.folderKey = digest(p.id)
    this.index = join(this.root, 'links.json')
  }
  private prepare() {
    mkdirSync(this.root, { recursive: true })
    if (
      lstatSync(this.root).isSymbolicLink() ||
      relative(realpathSync(this.root), this.root)
    )
      throw Error('请检查资料索引目录。')
  }
  private read(): z.infer<typeof book> {
    this.prepare()
    if (!existsSync(this.index)) return { folders: {}, links: [] }
    if (lstatSync(this.index).isSymbolicLink()) throw Error('索引位置异常。')
    return book.parse(JSON.parse(readFileSync(this.index, 'utf8')))
  }
  async load() {
    const settings = this.read()
    const folder = settings.folders[this.folderKey] || ''
    let listing: { files: ShelfFile[]; skipped: number; limited: boolean } = {
      files: [],
      skipped: 0,
      limited: false,
    }
    let warning = ''
    if (folder)
      try {
        listing = await scanShelf(folder)
      } catch {
        warning = '已选目录暂不可读，请检查磁盘或重新选择。'
      }
    this.bound = folder
    this.files = new Map(listing.files.map((v) => [v.key, v]))
    return {
      project: this.p,
      folder,
      warning,
      ...listing,
      links: settings.links.filter(
        (x) => x.project === this.p.id || this.files.has(x.key),
      ),
    }
  }
  async bind(folder: string) {
    if (folder) await safeRoot(folder)
    const settings = this.read()
    if (folder) settings.folders[this.folderKey] = folder
    else delete settings.folders[this.folderKey]
    writeLocal(this.index, settings)
    return this.load()
  }
  private source(key: string) {
    const file = this.files.get(key)
    if (
      !file ||
      !this.bound ||
      this.read().folders[this.folderKey] !== this.bound
    )
      throw Error('请刷新目录后再选择文件。')
    return file
  }
  async preview(key: string) {
    const file = this.source(key)
    const bytes = await readShelf(this.bound, file)
    return documentPreview(file.ext, bytes)
  }
  async attach(key: string, targetId: string) {
    const file = this.source(key)
    const target = this.p.targets.find((x) => x.id === targetId)
    if (!target) throw Error('请选择对应的项目、阶段、节点或版本。')
    const copy = target.kind === 'version'
    const bytes = await readShelf(this.bound, file)
    const settings = this.read()
    if (settings.folders[this.folderKey] !== this.bound)
      throw Error('目录已更换。')
    if (
      settings.links.some(
        (x) =>
          x.project === this.p.id && x.key === key && x.target.id === targetId,
      )
    )
      throw Error('同一文件已关联到此处。如需更新交付物，请登记下一版。')
    if (settings.links.length >= 8000) throw Error('本机关联已满，请先清理。')
    if (
      copy &&
      settings.links.reduce((total, x) => total + (x.copy ? x.size : 0), 0) +
        bytes.length >
        512 * 1024 * 1024
    )
      throw Error('该工作区本机交付副本已达 512 MiB。')
    const id = randomUUID()
    const record = link.parse({
      id,
      key,
      project: this.p.id,
      name: this.p.name,
      target,
      file: basename(file.name),
      at: Date.now(),
      copy,
      hash: copy ? digest(bytes) : undefined,
      size: file.size,
    })
    if (copy)
      writeFileSync(join(this.root, id + '.bin'), bytes, {
        flag: 'wx',
        flush: true,
      })
    settings.links.push(record)
    try {
      writeLocal(this.index, settings)
    } catch (error) {
      if (copy) unlinkSync(join(this.root, id + '.bin'))
      throw error
    }
    return this.load()
  }
  async copy(id: string) {
    const item = this.read().links.find(
      (x) => x.id === id && x.copy && x.project === this.p.id,
    )
    if (!item) throw Error('未找到当前项目中的已存版本。')
    const path = join(this.root, item.id + '.bin')
    const s = lstatSync(path)
    if (
      !s.isFile() ||
      s.nlink !== 1 ||
      s.size !== item.size ||
      s.size > 24 * 1024 * 1024
    )
      throw Error('本机副本不可读。')
    const data = readFileSync(path)
    if (digest(data) !== item.hash) throw Error('副本校验未通过，请核对文件。')
    return documentPreview(item.file.split('.').at(-1)!.toLowerCase(), data)
  }
  inventory() {
    const { links, folders } = this.read()
    return {
      paths: Object.entries(folders).map(([key, value]) => ({ key, value })),
      links: links.map((x) => ({
        id: x.id,
        name: x.name,
        target: x.target.title,
        file: x.file,
        bytes: x.copy ? x.size : null,
      })),
    }
  }
  async forget(key: string, value: string) {
    const settings = this.read()
    if (!value || settings.folders[key] !== value)
      throw Error('目录已变更，请重新核对。')
    delete settings.folders[key]
    writeLocal(this.index, settings)
    return this.load()
  }
  async remove(id: string, managed = false) {
    const settings = this.read()
    const old = settings.links.find(
      (x) => x.id === id && (managed || x.project === this.p.id),
    )
    if (!old) throw Error('关联已更改。')
    const file = join(this.root, old.id + '.bin')
    if (
      old.copy &&
      existsSync(file) &&
      (!lstatSync(file).isFile() || lstatSync(file).nlink !== 1)
    )
      throw Error('副本位置异常。')
    const next = settings.links.filter((x) => x !== old)
    writeLocal(this.index, { ...settings, links: next })
    if (old.copy && existsSync(file))
      try {
        unlinkSync(file)
      } catch (err) {
        writeLocal(this.index, settings)
        throw err
      }
    return this.load()
  }
}
