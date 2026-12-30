import type { Project, Task, Workspace } from './model.ts'
import { areas } from './model.ts'
import { projectDates, projectStages, nextDeliveryDate } from './workflow.ts'
import { dateKey, dayGap } from './dates.ts'
import { byFollowDate, followDate, isWaiting } from './waiting.ts'
import { nodeDate, receipt } from './delivery.ts'
import { nextAcceptance } from './workflow.ts'
export const active = (w: Workspace) => w.projects.filter((p) => !p.archived)
export function projectOrder(a: Project, b: Project) {
  if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1
  return (
    Number(!!b.block) - Number(!!a.block) ||
    (nextDeliveryDate(a) || '9999').localeCompare(
      nextDeliveryDate(b) || '9999',
    ) ||
    a.id.localeCompare(b.id)
  )
}
export function taskOrder(a: Task, b: Task) {
  const rank = { high: 0, medium: 1, low: 2 }
  return (
    Number(a.status === 'waiting') - Number(b.status === 'waiting') ||
    rank[a.priority] - rank[b.priority] ||
    (a.due || '9999').localeCompare(b.due || '9999') ||
    a.id.localeCompare(b.id, undefined, { numeric: true })
  )
}
export function projectFacts(w: Pick<Workspace, 'tasks'>, p: Project) {
  const stage = projectStages(p)[p.stage]
  const items = w.tasks.filter(
    (t) => t.source === p.id && t.stageId === stage.id,
  )
  const nodes = p.milestones || []
  return {
    manual: p.progress + '%',
    stage: items.length
      ? items.filter((t) => t.done).length + '/' + items.length
      : '暂无任务',
    accepted: nodes.length
      ? nodes.filter((m) => m.result === 'accepted').length + '/' + nodes.length
      : '未设节点',
  }
}
export function progressText(w: Workspace, p: Project) {
  const facts = projectFacts(w, p)
  return (
    '手填进度 ' +
    facts.manual +
    ' · 当前阶段 ' +
    facts.stage +
    ' · 验收通过 ' +
    facts.accepted
  )
}
// Recommendations are bounded by the active stage. Later work remains accessible
// in the plan, but never displaces a dependency or an unsigned checkpoint.
export function projectStep(w: Workspace, p: Project, today = dateKey()) {
  const stages = projectStages(p),
    current = stages[p.stage]
  const open = w.tasks.filter((t) => t.source === p.id && !t.done)
  const here = open.filter((t) => t.stageId === current.id)
  const node = nextAcceptance(p)
  const stageGate = (p.milestones || [])
    .filter(
      (m) =>
        m.result !== 'accepted' &&
        (m.stageId === current.id ||
          m.result === 'revision' ||
          m.result === 'conditional' ||
          stages.slice(0, p.stage).some((s) => s.id === m.stageId)),
    )
    .sort((a, b) => nodeDate(a).localeCompare(nodeDate(b)))[0]
  const candidates =
    here.length || stageGate ? here : open.filter((t) => !t.stageId)
  const waiting = candidates.filter(isWaiting).sort(byFollowDate)
  const first = waiting[0] as Task | undefined
  const follow =
    first && followDate(first) && followDate(first) <= today ? first : undefined
  const focused = ['running', 'paused'].includes(w.timer.phase)
    ? w.timer.taskId
    : undefined
  const task = candidates
    .filter((t) => !isWaiting(t))
    .sort(
      (a, b) =>
        Number(b.id === focused) - Number(a.id === focused) ||
        Number(b.status === 'doing') - Number(a.status === 'doing') ||
        taskOrder(a, b),
    )
    .at(0)
  const gate = stageGate || node
  const title =
    task?.title ||
    (waiting.length
      ? follow
        ? '跟进 · ' + (follow.waiting?.contact || follow.title)
        : '查看 ' + waiting.length + ' 项等待'
      : gate
        ? '核对验收 · ' + gate.title
        : stages[p.stage + 1]
          ? '核对下一阶段或补充任务'
          : receipt(p)
            ? '查看签收与归档'
            : '核对收尾与交付')
  return { task, node, gate, waiting, follow, title, current }
}
export function nextTask(w: Workspace, p: Project) {
  return projectStep(w, p).task
}
export function status(p: Project) {
  if (p.archived) return '已归档'
  if (p.block) return '阻塞'
  const days = dayGap(nextDeliveryDate(p))
  if (!Number.isFinite(days) && receipt(p)) return '已签收'
  if (days < 0) return '交付逾期'
  return days <= 3 ? '临近交付' : '正常推进'
}
export const sources = (w: Workspace) => [...w.projects, ...w.topics]
export const sourceName = (w: Workspace, id: string) =>
  sources(w).find((p) => p.id === id)?.name ||
  (id === 'work' ? '工作杂活' : areas[id as keyof typeof areas] || '无归属')
export const deliveries = (w: Workspace) =>
  active(w)
    .flatMap((p) =>
      projectDates(p)
        .filter((d) => !d.accepted)
        .map((d) => ({
          ...d,
          key: p.id + '/' + d.key,
          milestoneId: d.key === 'delivery' ? undefined : d.key,
          id: p.id,
          name: p.name,
        })),
    )
    .sort((a, b) => a.due.localeCompare(b.due))
