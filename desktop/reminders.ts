import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { dateKey } from '../src/domain/dates.ts'
import type { Workspace, Session } from '../src/domain/model.ts'
import type { RuntimeIntent } from '../src/domain/runtime.ts'
import { writeLocal } from './preferences.ts'

type ReminderData = Pick<Workspace, 'projects' | 'tasks' | 'timer'> & {
  last?: Session
}
export interface Notice {
  key: string
  title: string
  intent: RuntimeIntent
}
function digest(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}
export function dueNotices(data: ReminderData, now = new Date()): Notice[] {
  const today = dateKey(now)
  const clock = now.toTimeString().slice(0, 5)
  const hidden = new Set(
    data.projects.filter((p) => p.archived).map((p) => p.id),
  )
  const pending = data.tasks
    .filter(
      (t) =>
        !t.done &&
        !t.mutedInFamily &&
        !hidden.has(t.source) &&
        t.due === today &&
        t.time &&
        t.time <= clock,
    )
    .sort((a, b) => a.time!.localeCompare(b.time!))
  const notices: Notice[] = pending.map((t) => ({
    key: digest(['task', t.id, t.due, t.time]),
    title: t.time + ' · ' + t.title,
    intent: { kind: 'task', id: t.id },
  }))
  const { timer, last } = data
  const end =
    timer.phase === 'running' && timer.started !== null
      ? timer.started + timer.remaining * 1000
      : timer.phase === 'done' && last?.round
        ? last.end
        : 0
  // The renderer may settle the round just before the next native tick.
  if (end > 0 && end <= now.getTime() && dateKey(new Date(end)) === today) {
    notices.unshift({
      key: digest(['timer', end]),
      title: '本轮专注已完成，可以休息一下了。',
      intent: { kind: 'focus' },
    })
  }
  return notices
}

export function notificationFor(items: Notice[], privateMode: boolean) {
  const first = items[0]
  if (!first) return
  if (items.length > 1)
    return {
      body: '有 ' + items.length + ' 条提醒，请打开总日程查看。',
      intent: { kind: 'agenda' } as const,
    }
  return {
    body:
      privateMode && first.intent.kind === 'task'
        ? '有一项定时任务到点了，点击查看。'
        : first.title,
    intent: first.intent,
  }
}

// Only today's opaque hashes are retained. No titles, paths or database rows go in this file.
export class ReminderLog {
  private file: string
  private day = ''
  private keys = new Set<string>()
  private dirty = false
  constructor(profile: string) {
    this.file = join(profile, 'reminders.json')
    if (!existsSync(this.file)) return
    try {
      const data = JSON.parse(readFileSync(this.file, 'utf8'))
      if (
        typeof data.day === 'string' &&
        Array.isArray(data.keys) &&
        data.keys.every(
          (x: unknown) => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x),
        )
      ) {
        this.day = data.day
        this.keys = new Set(data.keys)
      }
    } catch {
      /* A missing or damaged cache never blocks workspace startup. */
    }
  }
  take(
    workspace: string,
    data: ReminderData | null,
    now = new Date(),
    extra: Notice[] = [],
  ) {
    const day = dateKey(now)
    if (day !== this.day) {
      this.day = day
      this.keys.clear()
      this.dirty = true
    }
    const notices: Notice[] = []
    for (const item of [...(data ? dueNotices(data, now) : []), ...extra]) {
      const id = digest([workspace, item.key])
      if (this.keys.has(id)) continue
      this.keys.add(id)
      notices.push(item)
      this.dirty = true
    }
    return notices
  }
  flush() {
    if (!this.dirty) return
    writeLocal(this.file, { day: this.day, keys: Array.from(this.keys) })
    this.dirty = false
  }
}
