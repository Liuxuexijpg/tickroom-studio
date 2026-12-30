import { dateKey, offsetDate } from './dates.ts'
import type { Task, Workspace, Project } from './model.ts'
import { projectStages } from './workflow.ts'
import { same } from './cloud.ts'
import { receipt, reschedule } from './delivery.ts'
import { trackDates } from './scheduling.ts'

type Move = {
  id: string
  kind: 'stage' | 'task' | 'node' | 'delivery'
  label: string
  from: string
  to: string
  key: string
}
export type DelayPlan = ReturnType<typeof delayPlan>
export function delayPlan(
  w: Workspace,
  projectId: string,
  stageId: string,
  days: number,
) {
  const p = w.projects.find((x) => x.id === projectId && !x.archived)
  if (!p || receipt(p)) throw Error('只能调整尚未签收的在办项目。')
  if (!Number.isInteger(days) || days < 1 || days > 365)
    throw Error('顺延天数应在 1 至 365 天之间。')
  const stages = projectStages(p)
  const ix = stages.findIndex((x) => x.id === stageId)
  if (ix < 0 || ix < p.stage) throw Error('请选择当前或后续阶段。')
  const anchor = p.stagePlans?.[stageId]
  if (!anchor) throw Error('请先在项目时间轴为该阶段设置起止日期。')
  const rows: Move[] = []
  const shift = (s: string) => {
    if (!s) return ''
    const result = offsetDate(days, new Date(s + 'T12:00:00'))
    if (!/^\d{4}-\d{2}-\d{2}$/.test(result)) throw Error('顺延超出日期范围。')
    return result
  }
  const later = new Set(stages.slice(ix).map((x) => x.id))
  const skipped: string[] = []
  const add = (
    kind: Move['kind'],
    id: string,
    label: string,
    from: string,
    to: string,
  ) => rows.push({ id, kind, key: kind + ':' + id, label, from, to })
  for (const stage of stages.slice(ix)) {
    const dates = p.stagePlans?.[stage.id]
    if (!dates) {
      skipped.push(stage.name + '未设起止日')
      continue
    }
    const start = stage.id === stageId ? dates.start : shift(dates.start)
    add(
      'stage',
      stage.id,
      stage.name,
      dates.start + ' ～ ' + dates.end,
      start + ' ～ ' + shift(dates.end),
    )
  }
  const validNodes =
    p.milestones?.filter((m) => m.stageId && later.has(m.stageId)) || []
  for (const node of validNodes) {
    if (node.result !== 'pending' || !node.due) continue
    add('node', node.id, node.title, node.due, shift(node.due))
  }
  const affected = w.tasks.filter(
    (t) =>
      !t.done &&
      t.area === 'work' &&
      t.source === p.id &&
      (t.stageId
        ? later.has(t.stageId)
        : validNodes.some((n) => n.id === t.milestoneId)),
  )
  for (const t of affected) {
    if (t.repeat) {
      skipped.push('重复任务「' + t.title + '」保留原规则')
      continue
    }
    if (!t.plannedFor && !t.due) continue
    const label = (plan: string, due: string) =>
      [plan ? '计划 ' + plan : '', due ? '截止 ' + due : '']
        .filter(Boolean)
        .join(' · ')
    add(
      'task',
      t.id,
      t.title,
      label(t.plannedFor || '', t.due),
      label(shift(t.plannedFor || ''), shift(t.due)),
    )
  }
  if (p.due) add('delivery', p.id, '项目交付', p.due, shift(p.due))
  return { p, stageId, days, affected, rows, skipped }
}
export const delayKeys = (plan: DelayPlan, related = true) =>
  plan.rows
    .filter(
      (row) => row.kind === 'stage' || (related && row.kind !== 'delivery'),
    )
    .map((row) => row.key)
export function applyDelay(
  w: Workspace,
  plan: DelayPlan,
  selected: string[],
  reason: string,
  today = dateKey(),
) {
  const { p, stageId, days } = plan
  if (!same(plan, delayPlan(w, p.id, stageId, days)))
    throw Error('排期或相关记录已变化，请重新预览。')
  const choices = new Set(selected)
  if (
    !choices.has('stage:' + stageId) ||
    selected.some((k) => !plan.rows.some((r) => r.key === k))
  )
    throw Error('请重新选择需要顺延的项目。')
  if (reason.trim().length > 500) throw Error('调整原因最多 500 字。')
  const shift = (s: string) =>
    s ? offsetDate(days, new Date(s + 'T12:00:00')) : ''
  const stagePlans = { ...p.stagePlans }
  for (const { kind, key, id } of plan.rows)
    if (kind === 'stage' && choices.has(key)) {
      const d = stagePlans[id]
      stagePlans[id] = {
        start: id === stageId ? d.start : shift(d.start),
        end: shift(d.end),
      }
    }
  const due = choices.has('delivery:' + p.id) ? shift(p.due) : p.due
  const next: Project = {
    ...p,
    stagePlans,
    due,
    dueChanges: reschedule(p, due, reason, today),
    milestones: p.milestones?.map((m) =>
      choices.has('node:' + m.id) ? { ...m, due: shift(m.due) } : m,
    ),
  }
  const moved = (t: Task) => choices.has('task:' + t.id) && t.source === p.id
  const result = trackDates(
    w,
    {
      ...w,
      projects: w.projects.map((x) => (x.id === p.id ? next : x)),
      tasks: w.tasks.map((t) =>
        moved(t)
          ? {
              ...t,
              plannedFor: t.plannedFor ? shift(t.plannedFor) : undefined,
              due: shift(t.due),
            }
          : t,
      ),
    },
    today,
  )
  const changed = result.tasks.filter(moved)
  function matches(s: Workspace) {
    return (
      same(
        s.projects.find((x) => x.id === p.id),
        next,
      ) &&
      changed.every((t) =>
        same(
          t,
          s.tasks.find((row) => row.id === t.id),
        ),
      )
    )
  }
  function undo(current: Workspace, day = dateKey()) {
    if (!matches(current)) return current
    const original = {
      ...p,
      dueChanges: reschedule(next, p.due, '撤销阶段顺延', day),
    }
    return trackDates(
      current,
      {
        ...current,
        projects: current.projects.map((x) => (x.id === p.id ? original : x)),
        tasks: current.tasks.map((t) => {
          const base = moved(t) && w.tasks.find((v) => v.id === t.id)
          return base ? { ...t, due: base.due, plannedFor: base.plannedFor } : t
        }),
      },
      day,
    )
  }
  return { data: result, matches, undo }
}
