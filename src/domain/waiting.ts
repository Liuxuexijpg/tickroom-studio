import { dateKey, dayGap } from './dates.ts'
import type { Task, Waiting, Workspace } from './model.ts'

export const isWaiting = (t: Task) => !t.done && t.status === 'waiting'
export function followDate(t: Task) {
  return isWaiting(t) && !t.dependencyHold ? t.waiting?.followUp || '' : ''
}
export function waitingFor(info?: Waiting) {
  return [info?.contact, info?.material].filter(Boolean).join(' · ')
}
export function followLabel(t: Task, today = dateKey()) {
  if (!isWaiting(t)) return ''
  const date = followDate(t)
  if (!date) return t.waiting?.followUp === null ? '暂不提醒' : '跟进日待补'
  const days = dayGap(date, today)
  if (days < 0) return '跟进已过期 ' + -days + ' 天'
  if (days === 0) return '今天跟进'
  return days === 1 ? '明天跟进' : date + ' 跟进'
}
export function waitSummary(t: Task, today = dateKey()) {
  if (!isWaiting(t)) return ''
  if (t.dependencyHold) return '等待前置任务 · 完成后自动解锁'
  return [followLabel(t, today), waitingFor(t.waiting) || '等待内容待补'].join(
    ' · ',
  )
}
export function byFollowDate(a: Task, b: Task) {
  return (
    (followDate(a) || '9999-99-99').localeCompare(
      followDate(b) || '9999-99-99',
    ) ||
    Number(a.waiting?.followUp === null) -
      Number(b.waiting?.followUp === null) ||
    (a.due || '9999').localeCompare(b.due || '9999') ||
    a.id.localeCompare(b.id)
  )
}
export function pendingFollowUps(w: Workspace, today: string) {
  const archived = new Set(
    w.projects.filter((p) => p.archived).map((p) => p.id),
  )
  return w.tasks
    .filter((t) => {
      const date = followDate(t)
      return date && date <= today && !archived.has(t.source)
    })
    .sort(byFollowDate)
}
