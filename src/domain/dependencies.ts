import type { Task, Workspace } from './model.ts'
import { finishSegment } from './focus.ts'
export function dependencies(w: Workspace, t: Task) {
  const ids = new Set(t.dependsOn || [])
  return w.tasks.filter((x) => ids.has(x.id))
}
export function downstream(w: Workspace, id: string) {
  const result = new Map<string, Task>()
  const children = new Map<string, Task[]>()
  for (const t of w.tasks)
    for (const key of t.dependsOn || []) {
      if (!children.has(key)) children.set(key, [])
      children.get(key)!.push(t)
    }
  const pending = [id]
  while (pending.length) {
    const key = pending.pop()!
    for (const t of children.get(key) || []) {
      if (result.has(t.id) || t.id === id) continue
      result.set(t.id, t)
      pending.push(t.id)
    }
  }
  return [...result.values()]
}
// Kahn's algorithm also handles large imports without recursion.
export function dependencyIssue(tasks: Task[]) {
  const indexed = new Map(tasks.map((x) => [x.id, x]))
  const after = new Map<string, string[]>()
  const need = new Map<string, number>()
  const queue: string[] = []
  for (const t of tasks) {
    const refs = t.dependsOn || []
    if (!refs.length) queue.push(t.id)
    else if (
      t.area !== 'work' ||
      t.repeat ||
      refs.length > 40 ||
      new Set(refs).size !== refs.length
    )
      return '仅单次工作任务可设置依赖，每项最多 40 个不同的前置任务。'
    for (const id of refs) {
      const parent = indexed.get(id)
      if (!parent || parent.area !== 'work' || parent.repeat)
        return '前置任务已删除、重复或移出工作区，请重新选择。'
      if (!after.has(id)) after.set(id, [])
      after.get(id)!.push(t.id)
    }
    need.set(t.id, refs.length)
  }
  let count = 0
  while (queue.length) {
    const key = queue.pop()!
    count++
    for (const id of after.get(key) || []) {
      const left = need.get(id)! - 1
      need.set(id, left)
      if (left === 0) queue.push(id)
    }
  }
  return count === tasks.length
    ? ''
    : '检测到循环依赖，请先移除互相等待的关系。'
}
// Only a wait introduced by this projection is automatically released.
// A manual wait (including an explicit follow-up date) always takes precedence.
export function reconcile(w: Workspace, now = Date.now()): Workspace {
  if (!w.tasks.some((t) => t.dependsOn?.length || t.dependencyHold)) return w
  const indexed = new Map(w.tasks.map((t) => [t.id, t]))
  let changed = false
  let stop = false
  const tasks = w.tasks.map((t) => {
    const refs = (t.dependsOn || []).filter(
      (id) => indexed.get(id)?.area === 'work' && !indexed.get(id)?.repeat,
    )
    const held = t.dependencyHold
    const blocked = !t.done && refs.some((id) => !indexed.get(id)?.done)
    const manual = t.status === 'waiting' && !held
    const status = blocked
      ? 'waiting'
      : held && t.status === 'waiting'
        ? held
        : t.status
    const dependencyHold =
      blocked && !manual
        ? held ||
          (t.status === 'doing' ? ('doing' as const) : ('todo' as const))
        : undefined
    if (
      blocked &&
      w.timer.taskId === t.id &&
      ['running', 'paused'].includes(w.timer.phase)
    )
      stop = true
    if (
      status === t.status &&
      dependencyHold === held &&
      refs.length === (t.dependsOn || []).length
    )
      return t
    changed = true
    return {
      ...t,
      dependsOn: refs.length ? refs : undefined,
      dependencyHold,
      status,
    }
  })
  const finished = stop ? finishSegment(w, now, true) : w
  const data = stop
    ? { ...finished, timer: { ...finished.timer, taskId: undefined } }
    : finished
  return changed || stop ? { ...data, tasks } : w
}
export function canComplete(w: Workspace, t: Task) {
  return !t.dependsOn?.length || dependencies(w, t).every((x) => x.done)
}
