import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import {
  chmod,
  link,
  lstat,
  mkdtemp,
  open,
  readdir,
  rmdir,
  statfs,
  unlink,
} from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import type { Database } from './data.ts'

const execute = promisify(execFile)
const pattern = /^tickroom-auto-(\d{4}-\d{2}-\d{2})\.dump$/
export function staleArchives(names: string[]) {
  // Keep seven successful days plus one recovery point in each of four older weeks.
  const sorted = names
    .filter((name) => pattern.test(name))
    .sort()
    .reverse()
  const weeks = new Set<number>()
  const remove: string[] = []
  for (const name of sorted.slice(7)) {
    const date = Date.parse(pattern.exec(name)![1] + 'T00:00:00Z')
    if (!Number.isFinite(date)) continue
    const week = Math.floor((date / 86400000 + 3) / 7)
    if (weeks.size < 4 && !weeks.has(week)) weeks.add(week)
    else remove.push(name)
  }
  return remove
}
export type ArchiveStatus = {
  state: 'disabled' | 'ready' | 'running' | 'error'
  day?: string
}
type Runner = (
  bin: string,
  args: string[],
  env: NodeJS.ProcessEnv,
) => Promise<string>
const run: Runner = async (bin, args, env) => {
  const { stdout } = await execute(bin, args, {
    env,
    timeout: 120000,
    maxBuffer: 1024 * 128,
    windowsHide: true,
  })
  return stdout
}
type Options = {
  directory?: string
  bin?: string
  libs?: string
  now?: () => number
  timeZone?: string
  run?: Runner
  connection?: NodeJS.ProcessEnv
  reportFailure?: () => void
}
export function dailyArchives(db: Database, options: Options = {}) {
  const directory = options.directory
  const now = options.now || Date.now
  const calendar = new Intl.DateTimeFormat('sv-SE', {
    timeZone: options.timeZone || 'Asia/Shanghai',
  })
  const runner = options.run || run
  const program = (file: string) =>
    options.bin ? join(options.bin, file) : file
  const env: NodeJS.ProcessEnv = { PATH: process.env.PATH }
  const connection = options.connection || process.env
  // No activation secret, SSH configuration, or unrelated environment is inherited.
  for (const key of [
    'PGHOST',
    'PGPORT',
    'PGUSER',
    'PGDATABASE',
    'PGPASSWORD',
    'PGPASSFILE',
    'PGSSLMODE',
    'PGSSLROOTCERT',
    'PGSSLCERT',
    'PGSSLKEY',
    'PGSERVICE',
    'PGSERVICEFILE',
  ])
    if (connection[key]) env[key] = connection[key]
  if (options.libs) env.LD_LIBRARY_PATH = options.libs
  let active: Promise<void> | undefined
  let retryAt = 0
  let status: ArchiveStatus = { state: directory ? 'ready' : 'disabled' }
  const verify = (file: string) =>
    runner(
      program('pg_restore'),
      ['--exit-on-error', '--file=/dev/null', file],
      env,
    )
  async function write(folder: string, day: string) {
    // Never expose archives through static assets. The dedicated directory must be private.
    if (!isAbsolute(folder) || !env.PGDATABASE)
      throw Error('Configuration required')
    const info = await lstat(folder)
    if (
      !info.isDirectory() ||
      (info.mode & 0o077) !== 0 ||
      info.uid !== process.getuid?.()
    )
      throw Error('Check backup directory permissions')
    const target = await db.query(
      "SELECT current_setting('server_version_num') AS version",
    )
    const major = Math.trunc(
      Number((target.rows[0] as { version: string }).version) / 10000,
    )
    for (const name of ['pg_dump', 'pg_restore']) {
      const banner = await runner(program(name), ['--version'], env)
      if (Number(banner.match(/PostgreSQL\)\s+(\d+)/)?.[1]) !== major)
        throw Error('PostgreSQL tool version mismatch')
    }
    const name = 'tickroom-auto-' + day + '.dump'
    const file = join(folder, name)
    const files = await readdir(folder, { withFileTypes: true })
    if (files.some((entry) => entry.name === name)) {
      if (!files.some((entry) => entry.name === name && entry.isFile()))
        throw Error()
      await verify(file)
      return
    }
    const result = await db.query(
      'SELECT pg_database_size(current_database())::text AS size',
    )
    const bytes = Number((result.rows[0] as { size: string }).size)
    const disk = await statfs(folder)
    if (
      !Number.isSafeInteger(bytes) ||
      bytes < 0 ||
      disk.bavail * disk.bsize < bytes + 512 * 1024 * 1024
    )
      throw Error('Insufficient disk space')
    const temp = await mkdtemp(join(folder, '.incomplete-'))
    const draft = join(temp, 'backup.dump')
    try {
      await runner(
        program('pg_dump'),
        [
          '--no-password',
          '--format=custom',
          '--lock-wait-timeout=5s',
          '--exclude-table-data=public.logins',
          '--exclude-table-data=public.family_invites',
          '--exclude-table-data=public.ai_connections',
          '--file=' + draft,
        ],
        env,
      )
      await chmod(draft, 0o600)
      await verify(draft)
      const handle = await open(draft, 'r')
      try {
        await handle.sync()
      } finally {
        await handle.close()
      }
      await link(draft, file)
    } finally {
      await unlink(draft).catch(() => {})
      await rmdir(temp).catch(() => {})
    }
    const names = files
      .filter((entry) => entry.isFile() && entry.name < name)
      .map((entry) => entry.name)
    for (const old of staleArchives([...names, name]))
      await unlink(join(folder, old))
  }
  return {
    status: () => ({ ...status }),
    // Called at startup and on successful private requests. No scheduled job is required.
    ensure() {
      if (active) return active
      const day = calendar.format(new Date(now()))
      if (!directory || status.day === day || now() < retryAt)
        return Promise.resolve()
      status = { ...status, state: 'running' }
      active = write(directory, day)
        .then(() => {
          status = { state: 'ready', day }
        })
        .catch(() => {
          retryAt = now() + 15 * 60 * 1000
          status = { ...status, state: 'error' }
          if (options.reportFailure) options.reportFailure()
          else
            console.error(
              'Database archive failed. Check the configured tools, directory ownership and available disk space.',
            )
        })
        .finally(() => {
          active = undefined
        })
      return active
    },
    finished: () => active || Promise.resolve(),
  }
}
