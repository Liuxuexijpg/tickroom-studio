import { dateKey, offsetDate } from '../src/domain/dates.ts'
import { DatabaseSync } from 'node:sqlite'
import { existsSync } from 'node:fs'
import { workspaceSchema } from '../src/domain/backup.ts'
import type { Workspace } from '../src/domain/model.ts'
import type { DatabaseState } from '../src/domain/desktop.ts'

// Each collection has its own row order. Object keys and entity ids survive a round-trip.
const lists = [
  'projects',
  'tasks',
  'goals',
  'topics',
  'sessions',
  'insights',
] as const
const maps = ['notes', 'noteLinks', 'reviews', 'drafts', 'reports'] as const
const tables = [...lists, ...maps]
type Collection = (typeof tables)[number]
interface Row {
  id: string
  position: number
  body: string
}
const applicationId = 0x5449434b
const version = 1

function rows(data: Workspace, table: Collection): Row[] {
  const value = data[table]
  if (!value) return []
  if (Array.isArray(value))
    return value.map((item, position) => ({
      id: 'id' in item ? item.id : String(position),
      position,
      body: JSON.stringify(item),
    }))
  return Object.entries(value).map(([id, item], position) => ({
    id,
    position,
    body: JSON.stringify(item),
  }))
}

export class WorkspaceDatabase {
  readonly file: string
  private db: DatabaseSync
  private cached: DatabaseState = { revision: 0, data: null }

  constructor(file: string) {
    this.file = file
    const create = !existsSync(file)
    this.db = new DatabaseSync(file, { allowExtension: false })
    try {
      this.db.exec('PRAGMA busy_timeout=2000; PRAGMA trusted_schema=OFF;')
      if (create) this.createTables()
      const app = this.db.prepare('PRAGMA application_id').get()?.application_id
      const v = this.db.prepare('PRAGMA user_version').get()?.user_version
      if (app !== applicationId || v !== version)
        throw Error('无法识别数据库或版本过新，已停止写入。')
      if (this.db.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok')
        throw Error('数据库完整性检查未通过。')
      // Additive migration for databases created before the review library.
      if (!create)
        this.db.exec(
          'CREATE TABLE IF NOT EXISTS insights (id TEXT PRIMARY KEY, position INTEGER NOT NULL, body TEXT NOT NULL CHECK(json_valid(body))) STRICT',
        )
      this.db.exec(
        'CREATE TABLE IF NOT EXISTS daily_snapshots(day TEXT PRIMARY KEY, revision INTEGER NOT NULL, saved_at TEXT NOT NULL, body TEXT NOT NULL CHECK(json_valid(body))) STRICT',
      )
      this.cached = this.read()
      this.db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;')
    } catch (err) {
      this.db.close()
      throw err
    }
  }
  private createTables() {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      this.db.exec(
        'PRAGMA application_id=' +
          applicationId +
          '; PRAGMA user_version=' +
          version,
      )
      this.db.exec(`CREATE TABLE workspace (
       id INTEGER PRIMARY KEY CHECK (id=1), revision INTEGER NOT NULL, settings TEXT NOT NULL
     ) STRICT;
     CREATE TABLE recovery (
       id INTEGER PRIMARY KEY CHECK (id=1), saved_at TEXT NOT NULL, data TEXT NOT NULL
     ) STRICT`)
      // Only fixed identifiers from tables above are used in SQL. Values are bound parameters.
      for (const table of tables) {
        this.db.exec(
          'CREATE TABLE ' +
            table +
            ' (id TEXT PRIMARY KEY, position INTEGER NOT NULL, body TEXT NOT NULL CHECK(json_valid(body))) STRICT',
        )
      }
      this.db
        .exec(`CREATE INDEX tasks_by_due ON tasks(json_extract(body,'$.due'),json_extract(body,'$.done'));
       CREATE INDEX tasks_by_source ON tasks(json_extract(body,'$.source'));
       CREATE INDEX sessions_by_start ON sessions(json_extract(body,'$.start'));
       COMMIT`)
    } catch (err) {
      this.db.exec('ROLLBACK')
      throw err
    }
  }
  private read(): DatabaseState {
    this.db.exec('BEGIN')
    try {
      const meta = this.db
        .prepare('SELECT revision,settings FROM workspace WHERE id=1')
        .get()
      if (!meta) return { revision: 0, data: null }
      const data = JSON.parse(String(meta.settings))
      const all = (table: Collection) =>
        this.db
          .prepare('SELECT id,body FROM ' + table + ' ORDER BY position')
          .all()
      for (const table of lists) {
        const list = all(table)
        if (!list.length && table === 'insights' && !data.hasInsights) continue
        if (!list.length && table === 'goals' && !data.hasGoals) continue
        data[table] = list.map((row) => JSON.parse(String(row.body)))
      }
      for (const table of maps) {
        const records = all(table)
        if (!records.length && table === 'noteLinks' && !data.hasNoteLinks)
          continue
        data[table] = Object.fromEntries(
          records.map((row) => [row.id, JSON.parse(String(row.body))]),
        )
      }
      delete data.hasInsights
      delete data.hasGoals
      delete data.hasNoteLinks
      return {
        revision: Number(meta.revision),
        data: workspaceSchema.parse(data),
      }
    } finally {
      this.db.exec('COMMIT')
    }
  }
  load(): DatabaseState {
    return structuredClone(this.cached)
  }
  // The main process only inspects these fields, never cloning notes or reports on a timer.
  reminderData() {
    const data = this.cached.data
    if (!data) return null
    return {
      tasks: data.tasks,
      projects: data.projects,
      timer: data.timer,
      last: data.sessions.at(-1),
    }
  }
  report(title: string): string {
    const reports = this.cached.data?.reports
    if (!reports || !Object.hasOwn(reports, title))
      throw Error('请先存入报告档案。')
    return reports[title]
  }
  save(expected: number, raw: unknown, restore = false) {
    if (expected !== this.cached.revision)
      throw Error('工作区已变化，请重新打开。')
    const data = workspaceSchema.parse(raw)
    const previous = this.cached.data
    const settings: Record<string, unknown> = {
      ...data,
      hasInsights: data.insights !== undefined,
      hasGoals: data.goals !== undefined,
      hasNoteLinks: data.noteLinks !== undefined,
    }
    for (const table of tables) delete settings[table]
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const revision =
        this.db.prepare('SELECT revision FROM workspace WHERE id=1').get()
          ?.revision ?? 0
      if (revision !== expected)
        throw Error('数据库已由另一个窗口修改，已阻止覆盖。')
      if (previous) {
        const day = dateKey()
        if (
          !this.db.prepare('SELECT 1 FROM daily_snapshots WHERE day=?').get(day)
        ) {
          this.db
            .prepare('INSERT INTO daily_snapshots VALUES(?,?,?,?)')
            .run(
              day,
              expected,
              new Date().toISOString(),
              JSON.stringify(previous),
            )
          this.db
            .prepare('DELETE FROM daily_snapshots WHERE day<?')
            .run(offsetDate(-13))
        }
      }
      if (restore && previous)
        this.db
          .prepare('INSERT OR REPLACE INTO recovery VALUES(1,?,?)')
          .run(new Date().toISOString(), JSON.stringify(previous))
      for (const table of tables) {
        const before = new Map(
          previous ? rows(previous, table).map((r) => [r.id, r]) : [],
        )
        const next = rows(data, table)
        const changed = next.filter((r) => {
          const old = before.get(r.id)
          before.delete(r.id)
          return old?.position !== r.position || old?.body !== r.body
        })
        if (changed.length) {
          const put = this.db.prepare(
            'INSERT OR REPLACE INTO ' + table + ' VALUES(?,?,?)',
          )
          for (const row of changed) put.run(row.id, row.position, row.body)
        }
        if (before.size) {
          const remove = this.db.prepare('DELETE FROM ' + table + ' WHERE id=?')
          for (const id of before.keys()) remove.run(id)
        }
      }
      this.db
        .prepare('INSERT OR REPLACE INTO workspace VALUES(1,?,?)')
        .run(expected + 1, JSON.stringify(settings))
      this.db.exec('COMMIT')
      this.cached = { revision: expected + 1, data }
      return expected + 1
    } catch (err) {
      this.db.exec('ROLLBACK')
      throw err
    }
  }
  snapshots() {
    return this.db
      .prepare(
        'SELECT day,revision FROM daily_snapshots ORDER BY day DESC LIMIT 14',
      )
      .all()
      .map((row) => ({ day: String(row.day), revision: Number(row.revision) }))
  }
  snapshot(day: string) {
    if (typeof day !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(day))
      throw Error('日期格式无效')
    const row = this.db
      .prepare('SELECT saved_at,body FROM daily_snapshots WHERE day=?')
      .get(day)
    if (!row) throw Error('恢复点不存在')
    return {
      data: workspaceSchema.parse(JSON.parse(String(row.body))),
      savedAt: String(row.saved_at),
    }
  }
  get hasRecovery() {
    return !!this.db.prepare('SELECT 1 FROM recovery WHERE id=1').get()
  }
  restorePrevious() {
    const row = this.db.prepare('SELECT data FROM recovery WHERE id=1').get()
    if (!row) throw Error('没有可恢复的记录。')
    this.save(this.cached.revision, JSON.parse(String(row.data)), true)
  }
  copyTo(file: string) {
    if (existsSync(file)) throw Error('目标数据库已存在。')
    this.db.prepare('VACUUM INTO ?').run(file)
  }
  close() {
    this.db.close()
  }
}
