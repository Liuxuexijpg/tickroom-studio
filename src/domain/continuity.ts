import { z } from 'zod'
import type {
  Workspace,
  Project,
  Task,
  ReturnPoint,
  WorkStamp,
} from './model.ts'
import { dateKey, dayGap } from './dates.ts'
import { replaceTask } from './taskList.ts'
import { projectStages } from './workflow.ts'
import { workReceipts } from './workJournal.ts'

export const guid = z
  .string()
  .min(1)
  .max(180)
  .refine((s) => !(s in Object.prototype))
export const line = (size: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(size)
    .regex(/^[^\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]+$/)
export const extraInput = z.strictObject({
  day: z.iso.date(),
  source: guid,
  taskId: guid.optional(),
  title: line(100),
  summary: line(500).optional(),
  minutes: z.int().min(1).max(1440).optional(),
  mark: z.enum(['doing', 'done']).default('done'),
})
export type ExtraInput = z.infer<typeof extraInput>
const norm = (s: string) =>
  s.trim().normalize('NFKC').toLocaleLowerCase().replace(/\s+/g, '')
export function currentProject(w: Workspace, id: string) {
  const p = w.projects.find((p) => p.id === id && !p.archived)
  if (!p) throw Error('找不到这个在办项目，请重新选择。')
  return p
}
export function recordWork(
  w: Workspace,
  raw: ExtraInput,
  ref: string,
  origin: WorkStamp['origin'],
  now = Date.now(),
): Workspace {
  const parsed = extraInput.safeParse(raw)
  if (!parsed.success)
    throw Error(
      '请检查工作标题、日期、用时和成果。标题最多 100 字，成果最多 500 字。',
    )
  const { day, source, title, taskId, summary, minutes, mark } = parsed.data
  const today = dateKey(new Date(now))
  if (day > today || dayGap(day, today) < -30)
    throw Error('只能补记今天和过去 30 天内的工作。')
  if (!/^[a-f0-9]{32}$/.test(ref)) throw Error('请刷新后重新补记。')
  if (workReceipts(w, day).has(ref)) throw Error('这条工作已经处理过。')
  const p = source === 'work' ? undefined : currentProject(w, source)
  const prior = taskId
    ? w.tasks.find(
        (t) => t.id === taskId && t.source === source && t.area === 'work',
      )
    : undefined
  if (taskId && (!prior || prior.done || prior.status === 'waiting'))
    throw Error('关联事项已变更、正在等待或已完成，请先核对任务。')
  if (prior?.repeat && day !== today)
    throw Error('重复任务请在当天确认，历史记录可单独补记。')
  if ((prior?.workLog?.length || 0) >= 1000)
    throw Error('这项任务的工作记录已满，请另建一项。')
  const text = summary || title
  if (
    w.tasks.some(
      (t) =>
        t.source === source &&
        norm(t.title) === norm(prior?.title || title) &&
        t.workLog?.some((l) => l.day === day && norm(l.text) === norm(text)),
    )
  )
    throw Error('这项进展当天已经记录过，请勿重复提交。')
  if (
    !prior &&
    w.tasks.some(
      (t) =>
        t.source === source &&
        norm(t.title) === norm(title) &&
        (!t.done || t.completedOn === day),
    )
  )
    throw Error('已有同名任务，请关联原任务或补充标题。')
  const done = mark === 'done'
  const t: Task = {
    ...(prior || {
      id: crypto.randomUUID(),
      source,
      area: 'work',
      title,
      stageId: p ? projectStages(p)[p.stage]?.id : undefined,
      priority: 'medium',
      due: day,
    }),
    done,
    completedOn: done ? day : undefined,
    status: done ? prior?.status || 'todo' : 'doing',
    workLog: [...(prior?.workLog || []), { day, text, mark, refs: [ref] }],
    workStamps: { ...prior?.workStamps, [ref]: { at: now, origin, minutes } },
  }
  return prior ? replaceTask(w, t, now) : { ...w, tasks: [...w.tasks, t] }
}

export function saveReturnPoint(
  w: Workspace,
  id: string,
  point: ReturnPoint | undefined,
): Workspace {
  const p = currentProject(w, id)
  if (point) {
    if (
      !point.text.trim() ||
      point.text.length > 500 ||
      point.next.length > 280
    )
      throw Error('请填写上次工作内容，并检查长度。')
    if (
      point.taskId &&
      !w.tasks.some((t) => t.source === id && t.id === point.taskId)
    )
      throw Error('原任务已移走，请重新选择。')
    if (
      point.milestoneId &&
      !p.milestones?.some((m) => m.id === point.milestoneId)
    )
      throw Error('该验收节点已变更。')
    if (
      point.note &&
      (!Object.hasOwn(w.notes, point.note) ||
        w.noteLinks?.[point.note]?.projectId !== id)
    )
      throw Error('原笔记已移走，请重新选择。')
  }
  return {
    ...w,
    projects: w.projects.map((item) =>
      item === p ? { ...p, returnPoint: point } : item,
    ),
  }
}

// Automatic suggestions are computed from existing evidence. They never replace a person's written handoff.
export function projectReturn(w: Workspace, p: Project) {
  if (p.archived) return
  const point = p.returnPoint
  const tasks = w.tasks.filter((t) => t.source === p.id && t.area === 'work')
  let last: { at: number; text: string; task: Task } | undefined
  for (const t of tasks) {
    for (const entry of t.workLog || []) {
      const at = t.workStamps?.[entry.refs[0]]?.at
      if (!at || dateKey(new Date(at)) !== entry.day || (last && last.at >= at))
        continue
      last = { at, text: entry.text, task: t }
    }
  }
  const session = w.sessions.reduce<(typeof w.sessions)[number] | undefined>(
    (best, s) =>
      s.source === p.id &&
      s.taskId &&
      s.end - s.start >= 60000 &&
      (!best || s.end > best.end)
        ? s
        : best,
    undefined,
  )
  const focused = tasks.find((t) => t.id === session?.taskId && !t.done)
  if (focused && session && (!last || session.end > last.at))
    last = {
      at: session.end,
      text: '上次专注 · ' + focused.title,
      task: focused,
    }
  if (!point && !last) return
  const task = point ? tasks.find((t) => t.id === point.taskId) : last?.task
  const note =
    point?.note &&
    w.noteLinks?.[point.note]?.projectId === p.id &&
    Object.hasOwn(w.notes, point.note)
      ? point.note
      : undefined
  const milestone = p.milestones?.find((m) => m.id === point?.milestoneId)
  return {
    project: p,
    at: point?.at || last!.at,
    text: point?.text || last!.text,
    next: point?.next || '',
    task,
    milestone,
    note,
    manual: !!point,
    newer: point && last && last.at > point.at ? last : undefined,
  }
}
export function latestReturn(w: Workspace) {
  const options = w.projects.map((p) => projectReturn(w, p)).filter((x) => !!x)
  return options.sort(
    (a, b) => (b.newer?.at || b.at) - (a.newer?.at || a.at),
  )[0]
}
export function newRef() {
  return crypto.randomUUID().replaceAll('-', '')
}
