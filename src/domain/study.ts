import type { Workspace, Topic, Task } from './model.ts'
import { byDeadline } from './taskList.ts'
export function currentTopic(w: Workspace) {
  const find = (id?: string) => w.topics.find((t) => t.id === id)
  const running =
    ['running', 'paused'].includes(w.timer.phase) && find(w.timer.source)
  if (running) return running
  const selected = find(w.studyTopic)
  if (selected) return selected
  const topics = new Map(w.topics.map((t) => [t.id, t]))
  for (let i = w.sessions.length - 1; i >= 0; i--) {
    const t = topics.get(w.sessions[i].source)
    if (t) return t
  }
  return w.topics[0]
}
export function topicTasks(w: Workspace, id: string) {
  const tasks = w.tasks
    .filter((t) => t.source === id)
    .sort((a, b) => Number(a.done) - Number(b.done) || byDeadline(a, b))
  const next = tasks.find((t) => !t.done && t.status !== 'waiting')
  const done = tasks.filter((t) => t.done).length
  return { tasks, next, done }
}
export function updateTopic(
  w: Workspace,
  id: string,
  change: Partial<Pick<Topic, 'name' | 'obsidian'>>,
): Workspace {
  return {
    ...w,
    topics: w.topics.map((t) => (t.id === id ? { ...t, ...change } : t)),
  }
}
export function removeTopic(w: Workspace, id: string): Workspace {
  if (
    !w.topics.some((t) => t.id === id) ||
    (w.timer.source === id && ['running', 'paused'].includes(w.timer.phase))
  )
    return w
  return {
    ...w,
    topics: w.topics.filter((t) => t.id !== id),
    studyTopic: w.studyTopic === id ? undefined : w.studyTopic,
    tasks: w.tasks.map((t) =>
      t.source === id ? { ...t, source: 'study' } : t,
    ),
    sessions: w.sessions.map((t) =>
      t.source === id ? { ...t, source: 'study' } : t,
    ),
    timer:
      w.timer.source === id
        ? { ...w.timer, source: 'study', taskId: undefined }
        : w.timer,
  }
}
export function appendPlan(
  w: Workspace,
  id: string,
  steps: { title: string; due: string }[],
): Workspace {
  if (!w.topics.some((t) => t.id === id)) return w
  const existing = new Set(
    w.tasks.filter((t) => t.source === id && !t.done).map((t) => t.title),
  )
  const tasks: Task[] = []
  for (const step of steps) {
    const title = step.title.trim()
    if (!title || existing.has(title)) continue
    existing.add(title)
    tasks.push({
      id: crypto.randomUUID(),
      title,
      due: step.due,
      source: id,
      area: 'study',
      priority: 'medium',
      status: 'todo',
      done: false,
    })
  }
  return { ...w, tasks: [...w.tasks, ...tasks] }
}
