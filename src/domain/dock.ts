import { z } from 'zod'
import { dateKey } from './dates.ts'
import type { Workspace } from './model.ts'
import { todayActions, remember } from './day.ts'
import { same } from './cloud.ts'
import { sourceName } from './selectors.ts'
import { isWaiting } from './waiting.ts'
import { replaceTask } from './taskList.ts'
import { finishSegment } from './focus.ts'

export const dockItem = z.strictObject({
  id: z.string().min(1).max(200),
  title: z.string().max(200),
  source: z.string().max(100),
  due: z.string().max(20),
  plan: z.string().max(20),
  action: z.enum(['start', 'pause', 'continue', 'busy', 'waiting']),
})
export const dockList = z.strictObject({
  count: z.int().nonnegative(),
  inbox: z.int().nonnegative(),
  hidden: z.boolean(),
  items: z.array(dockItem).max(60),
})
export type DockList = z.infer<typeof dockList>
export type DockChange =
  | { kind: 'jot'; text: string; id: string }
  | { kind: 'finish' | 'timer'; item: z.infer<typeof dockItem> }
export function dockSummary(
  w: Workspace,
  hidden: boolean,
  today = dateKey(),
): DockList {
  const busy = ['running', 'paused'].includes(w.timer.phase)
  const rows = todayActions(w, today)
  const items: DockList['items'] = hidden
    ? []
    : rows.slice(0, 60).map((t) => ({
        id: t.id,
        title: t.title.slice(0, 200),
        source: sourceName(w, t.source).slice(0, 100),
        due: t.due,
        plan: t.plannedFor || '',
        action: isWaiting(t)
          ? 'waiting'
          : !busy
            ? 'start'
            : t.id !== w.timer.taskId
              ? 'busy'
              : w.timer.phase === 'running'
                ? 'pause'
                : 'continue',
      }))
  return {
    items,
    count: rows.length,
    inbox: Object.keys(w.inbox || {}).length,
    hidden,
  }
}
export function applyDock(w: Workspace, change: DockChange, now = Date.now()) {
  if (change.kind === 'jot') return remember(w, change.id, change.text, now)
  const today = dateKey(new Date(now))
  const item = dockSummary(w, false, today).items.find(
    (t) => t.id === change.item.id,
  )
  if (!item || item.action === 'waiting' || !same(item, change.item))
    throw Error('任务已变化或正在等待，请刷新。')
  const task = w.tasks.find((t) => t.id === item.id)!
  if (change.kind === 'finish')
    return replaceTask(w, { ...task, done: true, completedOn: today }, now)
  if (item.action === 'busy') throw Error('请先结束另一轮专注。')
  if (item.action === 'pause') return finishSegment(w, now, false)
  return {
    ...w,
    studyTopic: w.topics.some((t) => t.id === task.source)
      ? task.source
      : w.studyTopic,
    timer: {
      ...w.timer,
      phase: 'running' as const,
      started: now,
      taskId: task.id,
      source: task.source,
      remaining:
        item.action === 'continue' ? w.timer.remaining : w.timer.minutes * 60,
    },
  }
}
