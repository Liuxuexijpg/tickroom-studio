import { dateKey, dayGap, offsetDate, weekStart } from './dates.ts'
import type { Area, Priority, Task, Workspace } from './model.ts'
import { insightTitle } from './learning.ts'
import { followDate } from './waiting.ts'
import { deliveries, sourceName } from './selectors.ts'
import { asDate, endOfMonth, nextDate, nextOccurrence } from './recurrence.ts'

export interface Entry {
  key: string
  id: string
  kind: 'insight' | 'task' | 'goal' | 'delivery' | 'milestone'
  title: string
  detail: string
  due: string
  area: Area
  priority: Priority
  task?: Task
  milestoneId?: string
  archived?: boolean
  planned?: boolean
  projected?: boolean
  followUp?: string
}
export function agendaEntries(w: Workspace) {
  const hidden = new Set(w.projects.filter((p) => p.archived).map((p) => p.id))
  const rows: Entry[] = []
  for (const task of w.tasks) {
    if (task.done || task.mutedInFamily || hidden.has(task.source)) continue
    rows.push({
      key: 'task/' + task.id,
      kind: 'task',
      id: task.id,
      task,
      followUp: followDate(task) || undefined,
      title: task.title,
      detail: sourceName(w, task.source),
      area: task.area,
      due: task.due,
      priority: task.priority,
    })
  }
  for (const d of deliveries(w)) {
    rows.push({
      key: 'project/' + d.key,
      kind: d.milestoneId ? 'milestone' : 'delivery',
      id: d.id,
      milestoneId: d.milestoneId,
      title: d.delivery || '项目交付',
      detail: d.name,
      area: 'work',
      priority: 'high',
      due: d.due,
    })
  }
  for (const g of w.goals || []) {
    if (
      g.achievedOn ||
      (g.achievedOn === undefined && !g.autoProgress && g.pct >= 100)
    )
      continue
    rows.push({
      key: 'goal/' + g.id,
      kind: 'goal',
      id: g.id,
      title: g.name,
      detail:
        g.pct >= 100 ? '准备完成 · 待确认达成' : '准备进度 ' + g.pct + '%',
      area: g.area || 'life',
      due: g.due || '',
      priority: g.priority || 'medium',
    })
  }
  for (const i of w.insights || []) {
    if (i.reviewOn)
      rows.push({
        key: 'insight/' + i.id,
        id: i.id,
        kind: 'insight',
        title: insightTitle(i),
        detail: '随手记复习',
        area: 'study',
        due: i.reviewOn,
        priority: 'medium',
      })
  }
  return rows
}
// Historical occurrences are separate from pending work used by planning and reminders.
export function agendaCompletions(w: Workspace): Entry[] {
  const hidden = new Set(w.projects.filter((p) => p.archived).map((p) => p.id))
  return w.tasks
    .filter((task) => task.done)
    .map((task) => ({
      key: 'task/' + task.id,
      kind: 'task',
      id: task.id,
      task,
      archived: hidden.has(task.source),
      title: task.title,
      detail:
        sourceName(w, task.source) +
        (hidden.has(task.source) ? ' · 已归档' : ''),
      area: task.area,
      due: task.completedOn || '',
      priority: task.priority,
    }))
}
export const effectiveDate = (s: string) => (s.length === 7 ? endOfMonth(s) : s)
export const orderLabels = {
  smart: '建议顺序',
  priority: '按优先级',
  due: '按日期',
}
export function agendaOrder(order: keyof typeof orderLabels, today: string) {
  const rank = { high: 0, medium: 1, low: 2 }
  function group(due: string) {
    const gap = dayGap(due, today)
    return gap < 0 ? 0 : gap === 0 ? 1 : gap <= 7 ? 2 : due ? 3 : 4
  }
  return (a: Entry, b: Entry) => {
    const d1 = effectiveDate(a.due),
      d2 = effectiveDate(b.due)
    const priority = rank[a.priority] - rank[b.priority]
    if (!!a.task?.done !== !!b.task?.done) return a.task?.done ? 1 : -1
    if (a.task?.done && b.task?.done) {
      const recent = d2.localeCompare(d1)
      return order === 'priority' ? priority || recent : recent || priority
    }
    const date =
      (d1 || '9999').localeCompare(d2 || '9999') ||
      (a.task?.time || '24:00').localeCompare(b.task?.time || '24:00')
    if (order === 'due') return date || priority
    if (order === 'priority') return priority || date
    // Waiting is an action only when it is time to follow up or a deadline has arrived.
    const parked = (x: Entry) =>
      x.task?.status === 'waiting' &&
      (!x.followUp || x.followUp > today) &&
      (!x.due || x.due > today)
    const first = (due: string, follow?: string, plan?: string) =>
      [due, follow, plan].filter(Boolean).sort()[0] || ''
    return (
      Number(parked(a)) - Number(parked(b)) ||
      group(
        first(d1, a.followUp, a.projected ? undefined : a.task?.plannedFor),
      ) -
        group(
          first(d2, b.followUp, b.projected ? undefined : b.task?.plannedFor),
        ) ||
      Number(!a.task?.time) - Number(!b.task?.time) ||
      priority ||
      date
    )
  }
}
export function firstAction(w: Workspace, today = dateKey()) {
  const candidates = agendaEntries(w).filter(
    (x) =>
      x.task &&
      (x.task.status === 'waiting'
        ? !!(x.followUp && x.followUp <= today) || !!(x.due && x.due <= today)
        : (x.task.status === 'doing' &&
            (!x.task.plannedFor || x.task.plannedFor <= today)) ||
          !!(x.task.plannedFor && x.task.plannedFor <= today) ||
          !!(x.due && x.due <= today) ||
          (x.id === w.timer.taskId &&
            ['running', 'paused'].includes(w.timer.phase))),
  )
  return (
    candidates.find(
      (x) =>
        x.id === w.timer.taskId &&
        ['running', 'paused'].includes(w.timer.phase),
    )?.task || candidates.sort(agendaOrder('smart', today))[0]?.task
  )
}
export function calendarDays(anchor: string, month: boolean) {
  const first = month
    ? weekStart(asDate(anchor.slice(0, 7) + '-01'))
    : asDate(anchor)
  const count = month
    ? Math.ceil(
        (1 + dayGap(endOfMonth(anchor.slice(0, 7)), dateKey(first))) / 7,
      ) * 7
    : 7
  return Array.from({ length: count }, (_, i) => offsetDate(i, first))
}

export const followOnly = (r: Entry) =>
  !!r.followUp && r.due === r.followUp && r.due !== r.task?.due

// Collapse contact and deadline in a range while keeping each occurrence on its own day.
export function rangeEntries(rows: Entry[]) {
  const deadlines = new Set(
    rows
      .filter((r) => !r.projected && !r.planned && r.task && !followOnly(r))
      .map((r) => r.id),
  )
  return rows.filter(
    (r) => (!r.planned && !followOnly(r)) || !deadlines.has(r.id),
  )
}

// Project future repetitions into the visible window without storing speculative tasks.
export function onCalendar(entries: Entry[], days: string[]) {
  const buckets = new Map(days.map((d) => [d, [] as Entry[]]))
  const last = days[days.length - 1]
  for (const row of entries) {
    buckets.get(row.due)?.push(row)
    const t = row.task
    if (t?.done) continue
    if (
      t?.plannedFor &&
      t.plannedFor !== row.due &&
      t.plannedFor !== row.followUp
    )
      buckets
        .get(t.plannedFor)
        ?.push({
          ...row,
          planned: true,
          key: row.key + '/plan/' + t.plannedFor,
          due: t.plannedFor,
        })
    if (row.followUp && row.followUp !== row.due)
      buckets.get(row.followUp)?.push({
        ...row,
        key: row.key + '/follow/' + row.followUp,
        due: row.followUp,
      })
    if (!t?.repeat || !t.due || t.due >= last) continue
    const anchorDay = t.anchorDay || asDate(t.scheduledDue || t.due).getDate()
    let due = nextOccurrence(t, days[0])
    while (due && due <= last) {
      buckets.get(due)?.push({
        ...row,
        due,
        followUp: undefined,
        key: row.key + '/repeat/' + due,
        projected: true,
      })
      due = nextDate({ due, repeat: t.repeat, anchorDay }, due)
    }
  }
  return buckets
}
