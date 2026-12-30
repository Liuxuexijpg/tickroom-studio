import type { Workspace, Task } from './model.ts'
import { z } from 'zod'
export const stepSchema = z.strictObject({
  title: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .regex(/^[^\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]+$/),
  minutes: z.int().min(5).max(120),
})
export type Step = z.infer<typeof stepSchema>
export function splitSteps(
  w: Workspace,
  task: Task,
  input: Step[],
  ref: string,
) {
  if (
    task.area !== 'work' ||
    task.done ||
    task.repeat ||
    task.status === 'waiting' ||
    !w.tasks.some((t) => t === task) ||
    (task.source !== 'work' &&
      !w.projects.some((x) => x.id === task.source && !x.archived))
  )
    throw Error('仅可拆分未完成、未等待的单次工作任务。')
  const parsed = z.array(stepSchema).min(1).max(8).safeParse(input)
  if (!parsed.success)
    throw Error('每次可添加 1 至 8 个单行步骤，每项预计 5 至 120 分钟。')
  const norm = (s: string) => s.toLowerCase().replace(/\s/g, '')
  const seen = new Set(
    w.tasks
      .filter((t) => !t.done && t.source === task.source)
      .map((t) => norm(t.title)),
  )
  return parsed.data.map(({ title, minutes }, i): Task => {
    const name = norm(title)
    if (seen.has(name))
      throw Error('已有同名工作「' + title + '」，请合并或修改后再提交。')
    seen.add(name)
    const id = ref + '-step-' + (i + 1)
    if (w.tasks.some((t) => t.id === id)) throw Error('这条拆分建议已经处理。')
    return {
      id,
      area: 'work',
      done: false,
      parentId: task.id,
      title,
      source: task.source,
      stageId: task.stageId,
      milestoneId: task.milestoneId,
      priority: task.priority,
      status: 'todo',
      estimateMinutes: minutes,
      due: task.due,
    }
  })
}
export function postponements(t: Task) {
  const rows = t.scheduleHistory || []
  const days = new Set<string>()
  let times = 0
  for (const date of rows.slice().reverse()) {
    if (!date.from || !date.to) continue
    if (date.to < date.from) break
    if (date.to === date.from) continue
    const token = date.day + ':' + date.from + ':' + date.to
    if (
      days.has(token) &&
      rows.some(
        (x) =>
          x.field !== date.field &&
          x.day === date.day &&
          x.from === date.from &&
          x.to === date.to,
      )
    )
      continue
    days.add(token)
    times++
  }
  return times
}
