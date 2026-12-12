import { dateKey, dayGap, offsetDate, weekStart } from './dates.ts'
import type { Area, Priority, Task, Workspace } from './model.ts'
import { deliveries, sourceName } from './selectors.ts'
import { asDate, endOfMonth, nextDate } from './recurrence.ts'

export interface Entry {
  key: string
  id: string
  kind: 'task' | 'goal' | 'delivery' | 'milestone'
  title: string
  detail: string
  due: string
  area: Area
  priority: Priority
  task?: Task
  milestoneId?: string
  projected?: boolean
}
export function agendaEntries(w: Workspace) {
  const hidden = new Set(w.projects.filter((p) => p.archived).map((p) => p.id))
  const rows: Entry[] = []
  for (const task of w.tasks) {
    if (task.done || hidden.has(task.source)) continue
    rows.push({
      key: 'task/' + task.id,
      kind: 'task',
      id: task.id,
      task,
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
    if (g.pct >= 100) continue
    rows.push({
      key: 'goal/' + g.id,
      kind: 'goal',
      id: g.id,
      title: g.name,
      detail: '进度 ' + g.pct + '%',
      area: g.area || 'life',
      due: g.due || '',
      priority: g.priority || 'medium',
    })
  }
  return rows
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
    const date =
      (d1 || '9999').localeCompare(d2 || '9999') ||
      (a.task?.time || '24:00').localeCompare(b.task?.time || '24:00')
    if (order === 'due') return date || priority
    if (order === 'priority') return priority || date
    return group(d1) - group(d2) || priority || date
  }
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

// Project future repetitions into the visible window without storing speculative tasks.
export function onCalendar(entries: Entry[], days: string[]) {
  const buckets = new Map(days.map((d) => [d, [] as Entry[]]))
  const last = days[days.length - 1]
  for (const row of entries) {
    buckets.get(row.due)?.push(row)
    const t = row.task
    if (!t?.repeat || !t.due || t.due >= last) continue
    const anchorDay = t.anchorDay || asDate(t.due).getDate()
    let due = nextDate(t, days[0])
    while (due && due <= last) {
      buckets.get(due)?.push({ ...row, due, projected: true })
      due = nextDate({ due, repeat: t.repeat, anchorDay }, due)
    }
  }
  return buckets
}
