import { canComplete, reconcile } from './dependencies.ts'
import { waitingFor } from './waiting.ts'
import { followUp } from './recurrence.ts'
import { dateKey } from './dates.ts'
import type { ItemType, Status, Task, Workspace } from './model.ts'
import { sourceName, taskOrder } from './selectors.ts'
import { stageName } from './workflow.ts'
import { finishSegment } from './focus.ts'

export const taskViews = {
  open: '未完成',
  overdue: '已逾期',
  today: '今天到期',
  planned: '计划今天',
  doing: '进行中',
  waiting: '等待中',
  done: '已完成',
} as const
export type TaskView = keyof typeof taskViews
export const taskGroups = {
  overdue: '已逾期',
  today: '今天到期',
  upcoming: '以后到期',
  planned: '已计划 · 无截止日',
  unscheduled: '未排期',
  completed: '完成记录',
} as const

export function taskGroup(t: Task, today: string): keyof typeof taskGroups {
  if (t.done) return 'completed'
  if (!t.due) return t.plannedFor ? 'planned' : 'unscheduled'
  if (t.due < today) return 'overdue'
  return t.due === today ? 'today' : 'upcoming'
}
export function matchesView(t: Task, view: TaskView, today = dateKey()) {
  if (t.done) return view === 'done'
  if (view === 'planned') return t.plannedFor === today
  if (view === 'overdue' || view === 'today')
    return taskGroup(t, today) === view
  return view === 'open' || t.status === view
}
export function byDeadline(a: Task, b: Task) {
  return (
    (a.due || a.plannedFor || '9999').localeCompare(
      b.due || b.plannedFor || '9999',
    ) || taskOrder(a, b)
  )
}
export function taskKeywords(task: Task) {
  return [
    task.title,
    task.description || '',
    task.practice?.result || '',
    ...(task.workLog?.map((log) => log.text) || []),
    waitingFor(task.waiting),
    task.waiting?.followUp || '',
  ]
}
export function taskList(
  w: Workspace,
  source: string,
  type: ItemType | '',
  search: string,
) {
  const projects = new Map(w.projects.map((p) => [p.id, p]))
  const query = search.trim().toLowerCase()
  return w.tasks
    .flatMap((task) => {
      const project = projects.get(task.source)
      if (
        project?.archived ||
        (source && source !== task.source) ||
        (type && type !== (task.itemType || 'task'))
      )
        return []
      const origin = project?.name || sourceName(w, task.source)
      const stage =
        stageName(project, task.stageId) || (project ? '项目通用' : '')
      if (
        query &&
        ![...taskKeywords(task), origin, stage].some((value) =>
          value.toLowerCase().includes(query),
        )
      )
        return []
      return [{ task, origin, stage, projectId: project?.id }]
    })
    .sort(({ task: a }, { task: b }) => {
      if (a.done && b.done)
        return (
          (b.completedOn || '').localeCompare(a.completedOn || '') ||
          taskOrder(a, b)
        )
      if (a.done !== b.done) return Number(a.done) - Number(b.done)
      return byDeadline(a, b)
    })
}

export function changeTaskStatus(w: Workspace, id: string, status: Status) {
  const task = w.tasks.find((t) => t.id === id)
  if (
    !task ||
    task.done ||
    task.status === status ||
    !!task.dependencyHold ||
    w.projects.some((p) => p.id === task.source && p.archived)
  )
    return w
  return replaceTask(
    w,
    {
      ...task,
      status,
      waiting:
        status === 'waiting' && task.waiting
          ? { ...task.waiting, followUp: undefined }
          : task.waiting,
    },
    Date.now(),
  )
}

export function receiveMaterial(w: Workspace, expected: Task) {
  if (
    expected.status !== 'waiting' ||
    expected.done ||
    !w.tasks.includes(expected)
  )
    return w
  return changeTaskStatus(w, expected.id, 'doing')
}

export function skipOccurrence(w: Workspace, task: Task, today = dateKey()) {
  if (
    task.done ||
    !w.tasks.includes(task) ||
    (task.id === w.timer.taskId &&
      ['running', 'paused'].includes(w.timer.phase))
  )
    return w
  const next = followUp(task, today)
  if (!next) return w
  const moved = {
    ...task,
    due: next.due,
    anchorDay: next.anchorDay,
    scheduledDue: undefined,
    plannedFor: undefined,
    plannedTime: undefined,
    plannedEnd: undefined,
    scheduleHistory: undefined,
    skippedDates: [...(task.skippedDates || []), task.due].slice(-30),
  }
  return { ...w, tasks: w.tasks.map((t) => (t.id === task.id ? moved : t)) }
}

// A completed or reassigned task must not keep accruing time on its old source.
export function replaceTask(w: Workspace, task: Task, now: number) {
  const previous = w.tasks.find((t) => t.id === task.id)
  if (!previous || (!previous.done && task.done && !canComplete(w, task)))
    return w
  const stop =
    w.timer.taskId === task.id &&
    (task.done || task.status === 'waiting' || task.source !== previous.source)
  const next =
    !previous.done && task.done
      ? followUp(task, dateKey(new Date(now)))
      : undefined
  const saved = next
    ? {
        ...task,
        repeat: undefined,
        anchorDay: undefined,
        followingId: next.id,
        scheduledDue: undefined,
      }
    : task
  const reassigned = previous.source !== task.source
  const tasks = w.tasks.map((t) =>
    t.id === task.id
      ? reassigned
        ? { ...saved, parentId: undefined }
        : saved
      : reassigned && t.parentId === task.id
        ? { ...t, parentId: undefined }
        : t,
  )
  if (next) tasks.push(next)
  const data = stop ? finishSegment(w, now, true) : w
  return {
    ...data,
    timer: stop ? { ...data.timer, taskId: undefined } : data.timer,
    ...(w.insights &&
      previous.source !== task.source && {
        insights: detachInsights(w, task.id),
      }),
    noteLinks:
      previous.source !== task.source && w.noteLinks
        ? Object.fromEntries(
            Object.entries(w.noteLinks).map(([name, link]) => [
              name,
              link.taskId === task.id ? { projectId: link.projectId } : link,
            ]),
          )
        : w.noteLinks,
    tasks,
  }
}

function detachInsights(w: Workspace, id: string) {
  return w.insights?.some((i) => i.taskId === id)
    ? w.insights.map((i) => (i.taskId === id ? { ...i, taskId: undefined } : i))
    : w.insights
}

// Keep only opaque receipts from the current day. No title, prompt, summary or file path.
export function removedWork(w: Workspace, tasks: Task[], now: number) {
  const day = dateKey(new Date(now))
  const refs = tasks.flatMap(
    (t) => t.workLog?.filter((x) => x.day === day).flatMap((x) => x.refs) || [],
  )
  if (!refs.length) return {}
  const retiredWork = Object.fromEntries(
    Object.entries(w.retiredWork || {}).filter(([, d]) => d === day),
  )
  for (const id of refs) retiredWork[id] = day
  return { retiredWork }
}
// Delete only the task. Preserve project evidence and time already spent, including
// an unfinished focus segment. Undo restores the links, never a running clock.
export function removeTask(w: Workspace, id: string, now: number) {
  const task = w.tasks.find((t) => t.id === id)
  if (!task || w.projects.some((p) => p.id === task.source && p.archived))
    return
  const focused = w.timer.taskId === id
  const settled = focused ? finishSegment(w, now, true) : w
  const data: Workspace = reconcile(
    {
      ...settled,
      ...removedWork(w, [task], now),
      tasks: w.tasks
        .filter((t) => t.id !== id)
        .map((t) => (t.parentId === id ? { ...t, parentId: undefined } : t)),
      ...(w.insights && { insights: detachInsights(w, id) }),
      timer: focused ? { ...settled.timer, taskId: undefined } : w.timer,
      noteLinks:
        w.noteLinks &&
        Object.fromEntries(
          Object.entries(w.noteLinks).map(([key, link]) => [
            key,
            link.taskId === id ? { projectId: link.projectId } : link,
          ]),
        ),
      sessions: settled.sessions.map((s) =>
        s.taskId === id ? { ...s, taskId: undefined } : s,
      ),
    },
    now,
  )
  function undo(current: Workspace): Workspace {
    // A cloud refresh, import or related edit invalidates this short-lived action.
    if (
      current.tasks !== data.tasks ||
      current.retiredWork !== data.retiredWork ||
      current.projects !== data.projects ||
      current.topics !== data.topics ||
      current.noteLinks !== data.noteLinks ||
      current.insights !== data.insights ||
      current.sessions !== data.sessions
    )
      return current
    return {
      ...current,
      tasks: w.tasks,
      ...(data.retiredWork !== w.retiredWork
        ? { retiredWork: w.retiredWork }
        : {}),
      noteLinks: w.noteLinks,
      ...(w.insights && { insights: w.insights }),
      sessions: settled.sessions,
    }
  }
  return { data, undo }
}
