import { createHash } from 'node:crypto'
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readSync,
  readdirSync,
  realpathSync,
} from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { zstdDecompressSync } from 'node:zlib'
import { dateKey } from '../src/domain/dates.ts'
import {
  scanQuery,
  workExcerpt,
  type Agent,
  type ScanReport,
  type ScanResult,
  type WorkClip,
} from '../src/domain/workCapture.ts'

// Do not enumerate browser profiles, databases, tool directories or user-supplied paths.
const locations: Record<Agent, [string, string, number]> = {
  codex: ['.codex', 'sessions', 3],
  workbuddy: ['.workbuddy', 'projects', 1],
  dsh: ['.dsh', 'sessions', 2],
}
const MiB = 1024 * 1024
const maxFiles = 120,
  maxVisible = 100
type RecordData = Record<string, unknown>
const obj = (v: unknown): RecordData =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as RecordData) : {}
function body(value: unknown, person: 'user' | 'assistant') {
  if (typeof value === 'string') return value
  if (!Array.isArray(value)) return ''
  const expected = person === 'user' ? 'input_text' : 'output_text'
  return value
    .map(obj)
    .filter(
      (x) =>
        (x.type === expected || x.type === 'text') &&
        typeof x.text === 'string',
    )
    .map((x) => x.text as string)
    .map((s) =>
      person === 'user'
        ? s.trim().match(/^<user_query>([\s\S]*?)<\/user_query>$/)?.[1] || s
        : s,
    )
    .filter((s) => !s.trimStart().startsWith('<'))
    .join('\n')
}
function moment(value: unknown) {
  const time =
    typeof value === 'number'
      ? new Date(value < 1e11 ? value * 1000 : value)
      : typeof value === 'string'
        ? new Date(value)
        : undefined
  if (time && Number.isFinite(time.valueOf())) return time
}
type Piece = { role: 'user' | 'assistant'; value: string; time: Date }
function message(source: Agent, row: RecordData): Piece | undefined {
  const data = obj(row.data)
  const event = obj(row.payload)
  const time = moment(source === 'dsh' ? row.time : row.timestamp)
  if (!time) return
  let m: RecordData
  if (source === 'dsh') {
    if (row.type === 'user/message') {
      if (obj(data.source).kind !== 'user') return
      m = data
    } else if (row.type === 'assistant/message') m = obj(data.message)
    else return
  } else if (source === 'workbuddy') {
    if (row.type !== 'message') return
    m = row
  } else {
    if (row.type === 'event_msg' && typeof event.message === 'string') {
      if (event.type === 'user_message')
        return { role: 'user', time, value: event.message }
      if (event.type === 'agent_message' && event.phase !== 'commentary')
        return { role: 'assistant', time, value: event.message }
      return
    }
    if (
      row.type !== 'response_item' ||
      event.type !== 'message' ||
      event.phase === 'commentary'
    )
      return
    m = event
  }
  if (m.role !== 'user' && m.role !== 'assistant') return
  return { role: m.role, time, value: body(m.content, m.role) }
}
const identity = (key: string) =>
  createHash('sha256').update(key).digest('hex').slice(0, 32)
const useful = (s: string) =>
  s.length >= 3 &&
  !/^(?:ok|好[的吧了]?|可以|确认|继续|不用了|谢谢|收到|明白|没问题|行|是的|对的)[。！.! ]*$/i.test(
    s,
  ) &&
  s.replace(/\[.*?\]/g, '').trim().length >= 2

// JSONL can span several concatenated Zstandard frames. Node decodes one frame
// per synchronous call, so always consume bytesWritten and keep the partial line.
function decode(
  buffer: Buffer,
  compressed: boolean,
  emit: (line: string) => void,
  budget: { decoded: number },
  report: ScanReport,
) {
  let carry: Buffer = Buffer.alloc(0),
    frames = 0
  while (buffer.length) {
    if (++frames > 30000 || budget.decoded <= 0) {
      report.limited = true
      return
    }
    let chunk: Buffer
    if (compressed) {
      const result = zstdDecompressSync(buffer, {
        info: true,
        maxOutputLength: Math.min(48 * MiB, budget.decoded),
      }) as unknown as { buffer: Buffer; engine: { bytesWritten: number } }
      const n = result.engine.bytesWritten
      if (!n || n > buffer.length) throw Error('Incomplete stream')
      chunk = result.buffer
      buffer = buffer.subarray(n)
    } else {
      chunk = buffer
      buffer = Buffer.alloc(0)
    }
    budget.decoded -= chunk.length
    const data = carry.length ? Buffer.concat([carry, chunk]) : chunk
    let cursor = 0,
      next = 0
    while ((next = data.indexOf(10, cursor)) !== -1) {
      if (next > cursor && next - cursor <= 2 * MiB)
        emit(data.toString('utf8', cursor, next))
      else if (next - cursor > 2 * MiB) report.limited = true
      cursor = next + 1
    }
    carry = data.subarray(cursor)
    if (carry.length > 2 * MiB) {
      report.limited = true
      carry = Buffer.alloc(0)
    }
  }
  if (carry.length) emit(carry.toString('utf8'))
}
type Located = { path: string; time: number }
function locate(home: string, source: Agent, report: ScanReport) {
  const [base, sub, maxDepth] = locations[source]
  const root = resolve(home, base, sub)
  const entries: Located[] = []
  let visited = 0
  const safeDir = (dir: string) => {
    const stat = lstatSync(dir)
    if (
      !stat.isDirectory() ||
      stat.isSymbolicLink() ||
      relative(dir, realpathSync.native(dir))
    )
      throw Error('Unsupported directory')
  }
  function visit(dir: string, depth: number) {
    safeDir(dir)
    const contents = readdirSync(dir, { withFileTypes: true })
    for (const entry of contents.sort((a, b) => b.name.localeCompare(a.name))) {
      if (++visited > 18000) {
        report.limited = true
        break
      }
      if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue
      const path = join(dir, entry.name)
      if (entry.isDirectory() && depth < maxDepth) {
        if (source === 'codex' && !/^\d{2,4}$/.test(entry.name)) continue
        try {
          visit(path, depth + 1)
        } catch {
          report.skipped++
        }
      } else if (
        entry.isFile() &&
        /\.jsonl(?:\.zst|\.zstd)?$/i.test(entry.name)
      ) {
        try {
          const info = lstatSync(path)
          if (info.nlink === 1 && info.isFile() && !info.isSymbolicLink())
            entries.push({ path, time: info.mtimeMs })
          else report.skipped++
        } catch {
          report.skipped++
        }
      }
    }
  }
  safeDir(resolve(home, base))
  visit(root, 0)
  return entries.sort((a, b) => b.time - a.time)
}

function readSession(
  path: string,
  budget: { bytes: number; decoded: number },
  report: ScanReport,
  emit: (line: string) => void,
) {
  const info = lstatSync(path)
  if (
    !info.isFile() ||
    info.isSymbolicLink() ||
    info.nlink !== 1 ||
    relative(path, realpathSync.native(path))
  )
    throw Error('Unsupported record')
  const compressed = !path.toLowerCase().endsWith('.jsonl')
  const max = Math.min(budget.bytes, compressed ? 48 * MiB : 384 * MiB)
  if (max <= 0 || (compressed && info.size > max)) {
    report.limited = true
    throw Error('Too large')
  }
  const fd = openSync(
    path,
    constants.O_RDONLY |
      (constants.O_NOFOLLOW || 0) |
      (constants.O_NONBLOCK || 0),
  )
  try {
    const current = fstatSync(fd)
    if (
      !current.isFile() ||
      current.dev !== info.dev ||
      current.ino !== info.ino ||
      current.nlink !== 1
    )
      throw Error('Changed file')
    const size = Math.min(info.size, max)
    if (size === 0) return
    if (size < info.size) report.limited = true
    const buf = Buffer.alloc(compressed ? size : Math.min(size, 512 * 1024))
    let read = 0,
      partial = Buffer.alloc(0),
      skip = size < info.size
    while (read < size) {
      const length = Math.min(buf.length, size - read)
      let received = 0
      while (received < length) {
        const n = readSync(
          fd,
          buf,
          received,
          length - received,
          info.size - size + read + received,
        )
        if (!n) throw Error('Changed file')
        received += n
      }
      read += received
      budget.bytes -= received
      if (compressed) {
        decode(buf, true, emit, budget, report)
        return
      }
      // Decode only complete lines. Large binary/tool records are never joined in memory.
      let start = 0
      while (start < received) {
        const end = buf.subarray(0, received).indexOf(10, start)
        const piece = buf.subarray(start, end < 0 ? received : end)
        if (partial.length + piece.length > 2 * MiB) skip = true
        if (!skip) {
          if (end < 0) partial = Buffer.concat([partial, piece])
          else
            emit(
              (partial.length
                ? Buffer.concat([partial, piece])
                : piece
              ).toString('utf8'),
            )
        }
        if (end < 0) break
        partial = Buffer.alloc(0)
        skip = false
        start = end + 1
      }
    }
    if (!skip && partial.length) emit(partial.toString('utf8'))
  } finally {
    closeSync(fd)
  }
}
function scanSource(home: string, source: Agent, day: string) {
  const report: ScanReport = {
    source,
    state: 'ok',
    files: 0,
    count: 0,
    skipped: 0,
    limited: false,
  }
  const clips: WorkClip[] = []
  const since = new Date(day + 'T00:00:00').valueOf()
  const budget = { bytes: 640 * MiB, decoded: 256 * MiB }
  let files: Located[]
  try {
    files = locate(home, source, report).filter((f) => f.time >= since)
  } catch (e) {
    report.state =
      (e as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'unreadable'
    return { clips, report }
  }
  const duplicates = new Set<string>()
  for (const { path } of files) {
    if (report.files >= maxFiles || budget.bytes <= 0 || budget.decoded <= 0) {
      report.limited = true
      break
    }
    let current: WorkClip | undefined
    let ignored = false
    const events: Piece[] = [],
      responses: Piece[] = []
    try {
      report.files++
      readSession(path, budget, report, (line) => {
        if (ignored || !line.trim()) return
        if (
          !/"type"\s*:\s*"(?:message|user_message|agent_message|session|user\/message|assistant\/message|session_meta)"/.test(
            line.slice(0, 1024),
          )
        )
          return
        let row: RecordData
        try {
          row = obj(JSON.parse(line))
        } catch {
          return
        }
        if (
          (row.type === 'session_meta' &&
            (obj(row.payload).parent_thread_id ||
              obj(obj(row.payload).source).subagent)) ||
          (row.type === 'session' && Number(row.delegationDepth) > 0)
        ) {
          ignored = true
          return
        }
        const m = message(source, row)
        if (!m || dateKey(m.time) !== day || m.value.length > 12000) return
        if (responses.length + events.length >= 5000) {
          report.limited = true
          return
        }
        if (row.type === 'event_msg') events.push(m)
        else responses.push(m)
      })
    } catch {
      report.skipped++
    }
    if (ignored) continue
    function finish() {
      if (!current) return
      const sig = current.request + '\n' + current.reply
      if (!duplicates.has(sig)) {
        clips.push(current)
        duplicates.add(sig)
      }
      current = undefined
    }
    for (const m of responses.some((m) => m.role === 'user')
      ? responses
      : events) {
      if (m.role === 'user') {
        const request = workExcerpt(m.value, 360)
        if (!request) continue
        finish()
        if (!useful(request)) continue
        const time = m.time.toTimeString().slice(0, 5)
        const ref = identity(
          source + '\0' + m.time.toISOString() + '\0' + request,
        )
        current = { source, time, request, reply: '', ref }
      } else if (current) {
        const reply = workExcerpt(m.value, 520)
        if (reply) current.reply = reply
      }
    }
    finish()
    if (clips.length > maxVisible * 3) {
      report.limited = true
      break
    }
  }
  report.count = clips.length
  return { clips, report }
}
export function scanAgentFiles(home: string, raw: unknown): ScanResult {
  const { sources, day } = scanQuery.parse(raw)
  const clips: WorkClip[] = [],
    reports: ScanReport[] = []
  for (const source of new Set(sources)) {
    const result = scanSource(home, source, day)
    reports.push(result.report)
    clips.push(...result.clips)
  }
  clips.sort((a, b) => b.time.localeCompare(a.time))
  const visible = clips.slice(0, maxVisible)
  for (const report of reports)
    if (visible.filter((c) => c.source === report.source).length < report.count)
      report.limited = true
  return { day, clips: visible, reports }
}
