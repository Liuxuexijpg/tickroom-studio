import type { Project, Task, Workspace } from './model.ts'
import { areas } from './model.ts'
import { projectDates, nextDeliveryDate } from './workflow.ts'
import { dayGap } from './dates.ts'
export const active = (w: Workspace) => w.projects.filter((p) => !p.archived)
export function projectOrder(a: Project, b: Project) {
  return (
    Number(!!b.block) - Number(!!a.block) ||
    (nextDeliveryDate(a) || '9999').localeCompare(nextDeliveryDate(b) || '9999')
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
export function nextTask(w: Workspace, p: Project) {
  return w.tasks
    .filter((t) => t.source === p.id && !t.done && t.status !== 'waiting')
    .sort(taskOrder)[0]
}
export function status(p: Project) {
  if (p.archived) return '已归档'
  if (p.block) return '阻塞'
  return dayGap(nextDeliveryDate(p)) <= 3 ? '临近交付' : '正常推进'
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
          id: p.id,
          name: p.name,
        })),
    )
    .sort((a, b) => a.due.localeCompare(b.due))
