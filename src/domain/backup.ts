import { z } from 'zod'
import type { Workspace } from './model.ts'
import { finishSegment } from './focus.ts'
import { validVault, validNoteFile } from './obsidian.ts'

const text = z.string(),
  id = text.min(1).refine((k) => !(k in Object.prototype))
const day = z.iso.date(),
  maybeDay = z.union([day, z.literal('')])
const record = <T extends z.ZodType>(value: T) => z.record(id, value)
const review = z.object({ best: text, stuck: text, next: text })
const milestone = z.object({
  id,
  title: text,
  stageId: id.optional(),
  due: day,
  deliverable: text,
  criteria: text,
  result: z.enum(['pending', 'revision', 'accepted']),
  record: text,
})
const project = z
  .object({
    id,
    name: text,
    color: text,
    stages: z.array(text).min(1),
    stageIds: z.array(id).optional(),
    stage: z.int().min(0),
    stagePlans: record(
      z.object({ start: day, end: day }).refine((v) => v.start <= v.end),
    ).optional(),
    milestones: z.array(milestone).optional(),
    progress: z.number().min(0).max(100),
    block: text,
    archived: z.boolean(),
    delivery: text,
    due: maybeDay,
    start: day,
  })
  .refine(
    (p) =>
      p.stage < p.stages.length &&
      (!p.stageIds ||
        (p.stageIds.length === p.stages.length &&
          new Set(p.stageIds).size === p.stageIds.length)),
  )
const hhmm = text.regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const planWindow = z
  .object({
    weekdays: z.array(z.int().min(0).max(6)).min(1).max(7),
    startTime: hhmm,
    endTime: hhmm,
    avoidDeliveries: z.boolean(),
    spread: z.boolean(),
  })
  .refine((w) => w.startTime < w.endTime)
const task = z.object({
  goalId: id.optional(),
  estimateMinutes: z.int().min(5).max(720).optional(),
  repeat: z.enum(['daily', 'weekly', 'monthly', 'weekdays']).optional(),
  anchorDay: z.int().min(1).max(31).optional(),
  time: text.regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  id,
  title: text,
  description: text.optional(),
  milestoneId: id.optional(),
  area: z.enum(['work', 'study', 'life']),
  source: id,
  itemType: z
    .enum(['task', 'bid', 'requirement', 'test', 'bug', 'fix'])
    .optional(),
  priority: z.enum(['high', 'medium', 'low']),
  status: z.enum(['todo', 'doing', 'waiting']),
  done: z.boolean(),
  stageId: id.optional(),
  completedOn: day.optional(),
  due: maybeDay,
})
const session = z
  .object({
    source: id,
    taskId: id.optional(),
    start: z.number().nonnegative(),
    end: z.number().nonnegative(),
    round: z.boolean(),
  })
  .refine((s) => s.end >= s.start)
const timer = z
  .object({
    source: id,
    taskId: id.optional(),
    minutes: z.number().positive(),
    remaining: z.number().nonnegative(),
    started: z.number().nonnegative().nullable(),
    phase: z.enum(['idle', 'paused', 'running', 'done']),
  })
  .refine(
    (t) =>
      t.remaining <= t.minutes * 60 &&
      (t.phase === 'running') === (t.started !== null),
  )
export const workspaceSchema = z
  .object({
    projects: z.array(project),
    studyTopic: id.optional(),
    obsidianVault: text.refine(validVault).optional(),
    tasks: z.array(task),
    topics: z.array(
      z.object({
        id,
        name: text,
        color: text,
        notes: z.array(text),
        obsidian: z
          .object({
            vault: text.refine(validVault),
            file: text.refine(validNoteFile),
          })
          .optional(),
      }),
    ),
    notes: record(text),
    reviews: record(review),
    reports: record(text),
    drafts: record(review),
    timer,
    sessions: z.array(session),
    seedDay: day,
    dark: z.boolean(),
    shirt: text,
    goals: z
      .array(
        z.object({
          id,
          name: text,
          autoProgress: z.boolean().optional(),
          planWindow: planWindow.optional(),
          area: z.enum(['work', 'study', 'life']).optional(),
          priority: z.enum(['high', 'medium', 'low']).optional(),
          due: z
            .union([maybeDay, text.regex(/^\d{4}-(0[1-9]|1[0-2])$/)])
            .optional(),
          pct: z.number().min(0).max(100),
        }),
      )
      .optional(),
    noteLinks: record(
      z.object({ projectId: id, taskId: id.optional() }),
    ).optional(),
  })
  .refine((w) =>
    [
      w.tasks,
      [...w.projects, ...w.topics],
      w.goals || [],
      ...w.projects.map((p) => p.milestones || []),
    ].every((rows) => new Set(rows.map((r) => r.id)).size === rows.length),
  )
const backup = z.object({
  format: z.literal('tickroom-workspace'),
  version: z.literal(1),
  savedAt: z.iso.datetime(),
  workspace: workspaceSchema,
})
export function exportBackup(data: Workspace, now = Date.now()) {
  return {
    format: 'tickroom-workspace',
    version: 1,
    savedAt: new Date(now).toISOString(),
    workspace:
      data.timer.phase === 'running' ? finishSegment(data, now, false) : data,
  }
}
export function readBackup(content: string): Workspace {
  let parsed: unknown
  try {
    parsed = JSON.parse(content)
  } catch {
    throw new Error('文件不是有效的 JSON。')
  }
  const result = backup.safeParse(parsed)
  if (!result.success)
    throw new Error(
      '备份格式、版本或数据无效。请使用刻间工作室导出的 JSON 文件。',
    )
  const data = result.data.workspace
  return data.timer.phase === 'running'
    ? finishSegment(data, new Date(result.data.savedAt).getTime(), false)
    : data
}
