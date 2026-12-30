import type { Project, Task, Workspace } from './model.ts'
import { dateKey, offsetDate, dayGap } from './dates.ts'
import { projectStages } from './workflow.ts'
import { agendaEntries, agendaOrder } from './agenda.ts'
import { postponements } from './steps.ts'
import { receipt } from './delivery.ts'
import { canComplete } from './dependencies.ts'

const dayOf = (ms: number) => dateKey(new Date(ms))
const minutes = (t: Task) => {
  if (t.estimateMinutes) return t.estimateMinutes
  if (t.plannedTime && t.plannedEnd) {
    const toMin = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3))
    return toMin(t.plannedEnd) - toMin(t.plannedTime)
  }
}
export function fitTasks(w: Workspace, budget: number, now = Date.now()) {
  const date = new Date(now),
    today = dateKey(date)
  const at = date.toTimeString().slice(0, 5)
  const ps = new Map(w.projects.map((p) => [p.id, p]))
  const openParents = new Set(
    w.tasks.filter((t) => !t.done && t.parentId).map((t) => t.parentId),
  )
  const candidates = agendaEntries(w)
    .filter((entry) => {
      const t = entry.task
      if (
        !t ||
        t.status === 'waiting' ||
        !canComplete(w, t) ||
        openParents.has(t.id)
      )
        return false
      if (
        t.plannedFor &&
        (t.plannedFor > today ||
          (t.plannedFor === today && t.plannedTime && t.plannedTime > at))
      )
        return false
      if (t.repeat && t.due > today && !t.plannedFor) return false
      const p = ps.get(t.source)
      if (
        p?.archived ||
        (p && receipt(p)) ||
        (p?.remindAfter && p.remindAfter > today)
      )
        return false
      if (
        p &&
        t.stageId &&
        projectStages(p).findIndex((s) => s.id === t.stageId) > p.stage
      )
        return false
      return true
    })
    .sort(agendaOrder('smart', today))
  const picks = candidates.flatMap((row) => {
    const task = row.task!
    const estimate = minutes(task)
    if (estimate && estimate > budget) return []
    const reason =
      task.due && task.due < today
        ? '已逾期'
        : task.due === today
          ? '今天到期'
          : task.plannedFor === today
            ? '今天安排'
            : task.status === 'doing'
              ? '接着上次'
              : task.priority === 'high'
                ? '高优先'
                : '可推进'
    return [
      {
        task,
        estimate,
        reason,
        duration: estimate
          ? Math.min(budget, Math.max(1, estimate))
          : Math.min(budget, 5),
      },
    ]
  })
  return picks.sort((a, b) => Number(!!b.estimate) - Number(!!a.estimate))
}
export function delayedWork(w: Workspace) {
  const ignored = new Set(
    w.projects
      .filter(
        (p) =>
          p.archived ||
          receipt(p) ||
          (p.remindAfter && p.remindAfter > dateKey()),
      )
      .map((p) => p.id),
  )
  const split = new Set(
    w.tasks.filter((x) => x.parentId).map((x) => x.parentId),
  )
  return w.tasks
    .filter(
      (t) =>
        t.area === 'work' &&
        !t.repeat &&
        !t.done &&
        t.status !== 'waiting' &&
        !t.mutedInFamily &&
        !ignored.has(t.source) &&
        !split.has(t.id),
    )
    .map((task) => ({ task, count: postponements(task) }))
    .filter((x) => x.count >= 3)
    .sort((a, b) => b.count - a.count)
}
export function staleProjects(w: Workspace, today = dateKey()) {
  const dates = new Map<string, string>()
  function set(id: string, day?: string) {
    if (day && day <= today && day > (dates.get(id) || '')) dates.set(id, day)
  }
  for (const session of w.sessions) set(session.source, dayOf(session.end))
  for (const t of w.tasks) {
    if (t.done) set(t.source, t.completedOn)
    for (const row of t.workLog || []) set(t.source, row.day)
    if (!t.workLog?.length)
      for (const stamp of Object.values(t.workStamps || {}))
        set(t.source, dayOf(stamp.at))
  }
  for (const p of w.projects) {
    set(p.id, p.advancedOn)
    if (p.returnPoint) set(p.id, dayOf(p.returnPoint.at))
    for (const step of p.handovers || []) set(p.id, step.day)
    for (const node of p.milestones || []) {
      for (const round of node.rounds || []) set(p.id, round.day)
      for (const v of node.versions || []) set(p.id, v.day)
    }
  }
  return w.projects
    .flatMap((p) => {
      if (
        p.archived ||
        p.start > today ||
        p.progress >= 100 ||
        receipt(p) ||
        (p.remindAfter && p.remindAfter > today) ||
        (w.timer.source === p.id &&
          ['running', 'paused'].includes(w.timer.phase))
      )
        return []
      const last = dates.get(p.id) || p.start
      const days = dayGap(today, last)
      if (days <= 5 || !Number.isFinite(days)) return []
      return [{ p, last, days }]
    })
    .sort((a, b) => b.days - a.days)
}
export function snooze(
  w: Workspace,
  base: Project,
  until: string,
  today = dateKey(),
) {
  if (
    !w.projects.includes(base) ||
    (until &&
      (!/^\d{4}-\d\d-\d\d$/.test(until) ||
        until <= today ||
        !Number.isFinite(dayGap(until, today)) ||
        dateKey(new Date(until + 'T12:00:00')) !== until))
  )
    throw Error('请核对项目与提醒日期。')
  return {
    ...w,
    projects: w.projects.map((p) =>
      p === base ? { ...p, remindAfter: until || undefined } : p,
    ),
  }
}
export type Activity = {
  date: string
  focus: number
  work: number
  study: number
  life: number
  practice: number
  extra: number
  total: number
}
export function activity(w: Workspace, now = Date.now(), weeks = 16) {
  const d = new Date(now)
  const count = (weeks - 1) * 7 + (d.getDay() || 7)
  const days = new Map<string, Activity>()
  const spans: { date: string; start: number; end: number }[] = []
  for (let i = 1 - count; i <= 0; i++) {
    const date = offsetDate(i, d)
    const start = new Date(date + 'T00:00:00')
    const end = new Date(start)
    end.setDate(end.getDate() + 1)
    spans.push({ date, start: +start, end: Math.min(+end, now) })
    days.set(date, {
      date,
      focus: 0,
      work: 0,
      study: 0,
      life: 0,
      practice: 0,
      extra: 0,
      total: 0,
    })
  }
  const begin = spans[0].start
  function add(start: number, end: number) {
    if (end <= begin || start > now || end <= start) return
    const date = dayOf(start),
      row = days.get(date)
    if (row && dayOf(end - 1) === date) {
      row.focus += (Math.min(end, now) - start) / 60000
      return
    }
    for (const span of spans)
      days.get(span.date)!.focus +=
        Math.max(0, Math.min(end, span.end) - Math.max(span.start, start)) /
        60000
  }
  for (const s of w.sessions) add(s.start, s.end)
  const t = w.timer
  if (t.started !== null)
    add(t.started, Math.min(now, t.started + t.remaining * 1000))
  for (const t of w.tasks) {
    const row = t.done && t.completedOn && days.get(t.completedOn)
    if (row) row[t.area]++
    const logged = new Map(
      (t.workLog || []).flatMap((row) =>
        row.refs.map((ref) => [ref, row.day] as const),
      ),
    )
    for (const [ref, change] of Object.entries(t.workStamps || {})) {
      const cell = days.get(logged.get(ref) || dayOf(change.at))
      if (cell) cell.extra += change.minutes || 0
    }
  }
  for (const item of Object.values(w.practice || {})) {
    if (item.kind !== 'attempt' && item.kind !== 'import') continue
    const hit = days.get(item.kind === 'attempt' ? item.date : item.row.day)
    if (hit) hit.practice++
  }
  for (const row of days.values()) {
    row.focus = Math.round(row.focus)
    row.total = row.work + row.life + row.study + row.practice
  }
  return [...days.values()]
}
