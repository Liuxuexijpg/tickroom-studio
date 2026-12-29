import {
  basename,
  dirname,
  isAbsolute,
  join,
  resolve,
  relative,
} from 'node:path'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  writeFileSync,
} from 'node:fs'
import { opendir, realpath } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import {
  insightFolder,
  inspectRequest,
  previewRequest,
  appendRequest,
  matchesAppend,
  type NoteResult,
} from '../src/domain/insightArchive.ts'
import { previewNote, appendNote } from '../shared/vaultAccess.ts'
import { insightFile } from '../shared/insightFiles.ts'
import { indexNotes, validVault } from '../src/domain/obsidian.ts'
import type { StorageInfo } from '../src/domain/desktop.ts'
import { WorkspaceDatabase } from './database.ts'

const configSchema = z
  .object({
    database: z
      .string()
      .refine((p) => isAbsolute(p) && basename(p) === 'tickroom.sqlite'),
    vaultRoot: z.string().refine((p) => !p || isAbsolute(p)),
    reportFolder: z.string(),
    autoArchive: z.boolean(),
  })
  .strict()
type Locations = z.infer<typeof configSchema>
const reserved = /^(?:con|aux|prn|nul|com[1-9]|lpt[1-9])(?:\.|$)/i
export function reportFolder(input: string) {
  const clean = input.trim().replaceAll('\\', '/')
  if (
    !clean ||
    clean.length > 160 ||
    clean
      .split('/')
      .some(
        (s) =>
          !s ||
          s.startsWith('.') ||
          s !== s.trim() ||
          s.endsWith('.') ||
          reserved.test(s) ||
          /[<>:"|?*\u0000-\u001f]/.test(s),
      )
  )
    throw Error('请填写仓库内的子目录，例如 刻间/报告。')
  return clean
}
export function reportName(input: string) {
  const clean = Array.from(
    input
      .normalize()
      .replace(/[\\/:*?"<>|#^[\]\u0000-\u001f]/g, '-')
      .trim(),
  )
    .slice(0, 86)
    .join('')
    .replace(/^\.+|[. ]+$/g, '')
  return !clean ? '报告' : reserved.test(clean) ? '报告-' + clean : clean
}

function safeFolder(root: string) {
  if (!root || !isAbsolute(root) || !validVault(basename(root)))
    throw Error('请先选择有效的仓库目录。')
  const dir = realpathSync.native(root)
  if (!lstatSync(dir).isDirectory()) throw Error('目录不可用。')
  return dir
}

function childDirectory(root: string, folder: string, create: boolean) {
  let current = safeFolder(root)
  if (relative(root, current)) throw Error('报告仓库位置已变动，请重新选择。')
  for (const name of reportFolder(folder).split('/')) {
    const next = join(current, name)
    if (create && !existsSync(next)) mkdirSync(next)
    const stat = lstatSync(next)
    if (
      !stat.isDirectory() ||
      stat.isSymbolicLink() ||
      relative(current, realpathSync.native(next)) !== name
    )
      throw Error('报告目录不能包含链接或跳转到仓库之外。')
    current = next
  }
  return current
}

export function writeMarkdown(
  root: string,
  folder: string,
  title: string,
  body: string,
) {
  const directory = childDirectory(root, folder, true)
  const base = reportName(title)
  for (let index = 1; index <= 999; index++) {
    const name = base + (index === 1 ? '' : ' (' + index + ')') + '.md'
    const file = join(directory, name)
    try {
      writeFileSync(file, body, { encoding: 'utf8', flag: 'wx', flush: true })
      return file
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      const stat = lstatSync(file)
      if (
        stat.isFile() &&
        !stat.isSymbolicLink() &&
        stat.size === Buffer.byteLength(body) &&
        readFileSync(file, 'utf8') === body
      )
        return file
    }
  }
  throw Error('同名报告过多，请更换目录。')
}

function checkDataDirectory(folder: string, database = true) {
  let dir = resolve(folder)
  while (true) {
    if (
      existsSync(join(dir, 'Tickroom Studio.exe')) &&
      existsSync(join(dir, 'resources', 'app.asar'))
    )
      throw Error(
        '请选择程序安装目录以外的位置，避免升级或卸载时丢失个人数据。',
      )
    if (database && existsSync(join(dir, '.git')))
      throw Error('请选择代码仓库以外的数据库目录。')
    if (dirname(dir) === dir) break
    dir = dirname(dir)
  }
}

export class LocalStorage {
  static recoverLocation(profile: string, file: string) {
    if (
      basename(file) !== 'tickroom.sqlite' ||
      !existsSync(file) ||
      lstatSync(file).isSymbolicLink()
    )
      throw Error('请选择已有的 tickroom.sqlite。')
    checkDataDirectory(realpathSync.native(dirname(file)))
    const db = new WorkspaceDatabase(file)
    db.close()
    const configPath = join(profile, 'locations.json')
    const recovery = configPath + '.' + randomUUID() + '.bak'
    if (existsSync(configPath))
      writeFileSync(recovery, readFileSync(configPath), {
        flag: 'wx',
        flush: true,
      })
    const temp = configPath + '.' + randomUUID() + '.tmp'
    writeFileSync(
      temp,
      JSON.stringify(
        {
          database: file,
          vaultRoot: '',
          reportFolder: '刻间/报告',
          autoArchive: false,
        },
        null,
        2,
      ),
      { flag: 'wx', flush: true },
    )
    renameSync(temp, configPath)
  }
  readonly defaultDatabase: string
  private configPath: string
  private config: Locations
  db: WorkspaceDatabase
  constructor(profile: string) {
    mkdirSync(profile, { recursive: true })
    this.defaultDatabase = join(
      realpathSync.native(profile),
      'data',
      'tickroom.sqlite',
    )
    this.configPath = join(profile, 'locations.json')
    const configured = existsSync(this.configPath)
    this.config = configured
      ? configSchema.parse(JSON.parse(readFileSync(this.configPath, 'utf8')))
      : {
          database: this.defaultDatabase,
          vaultRoot: '',
          reportFolder: '刻间/报告',
          autoArchive: false,
        }
    if (configured && !existsSync(this.config.database))
      throw Error('已配置的数据库不可用，请检查磁盘或还原原文件后再启动。')
    if (!configured)
      mkdirSync(dirname(this.config.database), { recursive: true })
    this.db = new WorkspaceDatabase(this.config.database)
    if (!configured) this.configure({})
  }
  info(version: string): StorageInfo {
    return {
      ...this.config,
      defaultDatabase: this.defaultDatabase,
      version,
      hasRecovery: this.db.hasRecovery,
    }
  }
  private configure(changes: Partial<Locations>) {
    const next = configSchema.parse({ ...this.config, ...changes })
    const stage = this.configPath + '.' + randomUUID() + '.tmp'
    writeFileSync(stage, JSON.stringify(next, null, 2), {
      flag: 'wx',
      flush: true,
    })
    renameSync(stage, this.configPath)
    this.config = next
  }
  target(folder: string) {
    const directory = realpathSync.native(folder)
    checkDataDirectory(directory)
    return join(directory, 'tickroom.sqlite')
  }
  changeDatabase(folder: string, existing: boolean) {
    const file = this.target(folder)
    if (relative(this.db.file, file) === '') return
    if (existing !== existsSync(file)) throw Error('目标目录有变动，请重试。')
    if (!existing) this.db.copyTo(file)
    if (lstatSync(file).isSymbolicLink())
      throw Error('无法使用链接文件作为数据库。')
    const next = new WorkspaceDatabase(file)
    try {
      this.configure({ database: file, autoArchive: false })
    } catch (err) {
      next.close()
      throw err
    }
    this.db.close()
    this.db = next
  }
  chooseVault(path: string) {
    const vaultRoot = path ? safeFolder(path) : ''
    if (vaultRoot) checkDataDirectory(vaultRoot, false)
    this.configure({ vaultRoot, autoArchive: false })
  }
  setArchive(folder: string, auto: boolean) {
    if (!this.config.vaultRoot) throw Error('请先选择报告仓库。')
    safeFolder(this.config.vaultRoot)
    this.configure({ reportFolder: reportFolder(folder), autoArchive: auto })
  }
  async insight(raw: unknown): Promise<NoteResult> {
    const { action, id, request } = inspectRequest.parse(raw)
    const item = this.db.load().data?.insights?.find((i) => i.id === id)
    if (!item?.obsidian?.enabled || item.obsidian.request !== request)
      return { status: 'changed' }
    try {
      const dir = childDirectory(
        this.config.vaultRoot,
        insightFolder,
        action === 'write',
      )
      return await insightFile(dir, item, action === 'write')
    } catch (e) {
      return {
        status:
          action === 'inspect' &&
          (e as NodeJS.ErrnoException)?.code === 'ENOENT'
            ? 'missing'
            : 'unavailable',
      }
    }
  }
  async previewAppend(raw: unknown) {
    const { file } = previewRequest.parse(raw)
    const root = this.config.vaultRoot
    if (!root) throw Error('请先选择仓库目录。')
    const preview = await previewNote(root, file)
    if (this.config.vaultRoot !== root) throw Error('仓库已切换。')
    return preview
  }
  async append(raw: unknown): Promise<NoteResult> {
    const req = appendRequest.parse(raw)
    const root = this.config.vaultRoot
    const item = this.db.load().data?.insights?.find((i) => i.id === req.id)
    if (!root || !matchesAppend(item, req)) return { status: 'changed' }
    return appendNote(root, req.file, req.version, item)
  }
  // The local study picker only needs names and never opens the documents.
  async indexVault() {
    const config = this.config
    const root = config.vaultRoot
    if (!root) throw Error('请先选择仓库目录。')
    const queue = [root]
    const paths: string[] = []
    let count = 0
    while (queue.length) {
      const folder = queue.pop()!
      if (this.config !== config || relative(folder, await realpath(folder)))
        throw Error('仓库位置已变动，请重新选择。')
      const directory = await opendir(folder)
      for await (const item of directory) {
        if (item.isSymbolicLink() || item.name.startsWith('.')) continue
        if (++count > 100000)
          throw Error('目录过大，可改用复制笔记 URL 的方式绑定。')
        const file = join(folder, item.name)
        if (item.isDirectory()) queue.push(file)
        else if (item.isFile() && item.name.toLowerCase().endsWith('.md')) {
          paths.push(
            basename(root) + '/' + relative(root, file).replaceAll('\\', '/'),
          )
        }
      }
    }
    if (this.config !== config) throw Error('仓库已切换，请重新读取。')
    const index = indexNotes(paths)
    if (!index) throw Error('此仓库还没有可列出的 Markdown 笔记。')
    return index
  }
  get reportPath() {
    return childDirectory(
      this.config.vaultRoot,
      this.config.reportFolder,
      false,
    )
  }
  archive(title: string) {
    const body = this.db.report(title)
    return writeMarkdown(
      this.config.vaultRoot,
      this.config.reportFolder,
      title,
      body,
    )
  }
}
