import { z } from 'zod'
import { dateKey, offsetDate } from './dates.ts'
import { agendaEntries, agendaOrder } from './agenda.ts'
import { same } from './cloud.ts'
import type { Workspace, Task, Review } from './model.ts'
import { replaceTask } from './taskList.ts'
import { isWaiting } from './waiting.ts'

import { quickSchema, type Thought } from './inbox.ts'
export function remember(
  w: Workspace,
  id: string,
  text: string,
  at = Date.now(),
) {
  const item = quickSchema.safeParse({ text, at })
  if (!item.success || !id || id in Object.prototype)
    throw Error('请写 1 到 500 字。')
  const old = w.inbox?.[id]
  if (old) {
    if (old.text === text.trim()) return w
    throw Error('这条收件已变化，请重新核对。')
  }
  return { ...w, inbox: { ...w.inbox, [id]: item.data } }
}
export function amend(
  w: Workspace,
  id: string,
  expected: Thought,
  value?: string,
): Workspace {
  if (!same(w.inbox?.[id], expected)) throw Error('收件已变化，请重新打开。')
  const inbox = { ...w.inbox }
  if (value === undefined) delete inbox[id]
  else inbox[id] = quickSchema.parse({ ...expected, text: value })
  return { ...w, inbox }
}
export function todayActions(w: Workspace, today = dateKey()) {
  const sorted = agendaEntries(w)
    .filter((x) => x.task)
    .sort(agendaOrder('smart', today))
  const active = ['running', 'paused'].includes(w.timer.phase)
  return sorted
    .flatMap((x) => {
      const t = x.task!
      const busy = active && w.timer.taskId === x.id
      if (busy) return [t]
      const due = t.due && t.due <= today
      if (isWaiting(t))
        return due || (x.followUp && x.followUp <= today) ? [t] : []
      if (
        due ||
        (t.plannedFor && t.plannedFor <= today) ||
        (t.status === 'doing' && (!t.plannedFor || t.plannedFor <= today))
      )
        return [t]
      return []
    })
    .sort(
      (a, b) =>
        Number(active && b.id === w.timer.taskId) -
        Number(active && a.id === w.timer.taskId),
    )
}
export type WrapChoice =
  'keep' | 'complete' | 'tomorrow' | 'plan' | 'follow' | 'due'
export type WrapRow = { task: Task; choice: WrapChoice; date?: string }
export function wrapUp(
  w: Workspace,
  edits: WrapRow[],
  day: string,
  review: Review,
  base: Review | undefined,
  now = Date.now(),
): Workspace {
  if (dateKey(new Date(now)) !== day) throw Error('已跨天，请重新打开收工。')
  if (!same(w.drafts[day], base)) throw Error('复盘已变化，请先重新打开。')
  let next = w
  const seen = new Set<string>()
  for (const { task, choice, date } of edits) {
    if (choice === 'keep') continue
    const current = next.tasks.find((t) => t.id === task.id)
    if (
      !current ||
      current.done ||
      seen.has(current.id) ||
      !same(current, task) ||
      w.projects.some((p) => p.id === current.source && p.archived)
    )
      throw Error('「' + task.title + '」已变化，请重新打开后核对。')
    seen.add(current.id)
    const newDay = choice === 'tomorrow' ? offsetDate(1, new Date(now)) : date
    if (
      choice !== 'complete' &&
      (!newDay || !z.iso.date().safeParse(newDay).success || newDay <= day)
    )
      throw Error('「' + task.title + '」请选择明天或之后的日期。')
    if (current.dependencyHold && choice === 'follow')
      throw Error('依赖任务完成后会自动解锁，无需设置跟进日。')
    if (isWaiting(current) && choice !== 'follow' && choice !== 'due')
      throw Error('请先处理等待中的任务。')
    if (current.repeat && choice === 'due')
      throw Error('请从任务详情调整重复日期。')
    if (choice === 'follow' && !isWaiting(current))
      throw Error('仅等待中的任务可改跟进日期。')
    if (
      choice !== 'complete' &&
      next.timer.taskId === current.id &&
      ['running', 'paused'].includes(next.timer.phase)
    )
      throw Error('先结束「' + task.title + '」的专注，再安排到其他日期。')
    const result: Task =
      choice === 'complete'
        ? { ...current, done: true, completedOn: day }
        : choice === 'due'
          ? { ...current, due: newDay! }
          : choice === 'follow'
            ? {
                ...current,
                waiting: {
                  contact: '',
                  material: '',
                  ...current.waiting,
                  followUp: newDay,
                },
              }
            : {
                ...current,
                plannedFor: newDay,
                plannedTime: undefined,
                plannedEnd: undefined,
                status: 'todo',
              }
    next = replaceTask(next, result, now)
  }
  if (Object.values(review).some((v) => v.trim()) || base) {
    next = {
      ...next,
      drafts: { ...next.drafts, [day]: review },
      ...(Object.values(review).some((v) => v.trim())
        ? { reviews: { ...next.reviews, [day]: review } }
        : {}),
    }
  }
  return next
}
