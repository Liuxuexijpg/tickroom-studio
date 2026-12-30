import { noteRecord } from './knowledgeSchema.ts'
import { vaultBinding } from './checkLines.ts'
import { dependencyIssue, reconcile } from './dependencies.ts'
import { z } from 'zod'
import { operation } from './operation.ts'
import { quickSchema } from './inbox.ts'
import { practiceSchema } from './practice.ts'
import { experienceLabels, type Workspace } from './model.ts'
import { finishSegment } from './focus.ts'
import { validVault, validNoteFile } from './obsidian.ts'
import { logEntry } from './workCapture.ts'
import { insightLink } from './insightArchive.ts'

const text = z.string(),
  id = text.min(1).refine((k) => !(k in Object.prototype))
const day = z.iso.date(),
  maybeDay = z.union([day, z.literal('')])
const record = <T extends z.ZodType>(value: T) => z.record(id, value)
const review = z.object({ best: text, stuck: text, next: text })
const conclusion = {
  criteria: text,
  result: z.enum(['pending', 'revision', 'conditional', 'accepted']),
  record: text,
  reviewer: text.max(120).optional(),
  followUp: day.optional(),
  exception: text.max(1200).optional(),
}
const milestone = z.object({
  ...conclusion,
  versions: z
    .array(
      z
        .strictObject({
          id,
          day,
          label: text.trim().min(1).max(80),
          materials: text.trim().min(1).max(3000),
          criteria: text.trim().min(1).max(1600),
          changes: text.max(1400),
          result: conclusion.result,
          reason: text.max(1400),
          reviewer: text.max(120),
          final: z.boolean(),
        })
        .refine(
          (v) =>
            (!v.final || v.result === 'accepted') &&
            (v.result !== 'revision' || !!v.reason.trim()) &&
            (v.result === 'pending' || !!v.reviewer.trim()),
        ),
    )
    .max(100)
    .refine(
      (list) =>
        new Set(list.map((v) => v.id)).size === list.length &&
        new Set(list.map((v) => v.label)).size === list.length &&
        list.every(
          (v, i) =>
            (!v.final || i === list.length - 1) && (!i || !!v.changes.trim()),
        ),
    )
    .optional(),
  formal: z.boolean().optional(),
  rounds: z
    .array(
      z.object({
        ...conclusion,
        day: day.optional(),
        openItems: z.array(text).optional(),
      }),
    )
    .optional(),
  id,
  title: text,
  stageId: id.optional(),
  due: day,
  deliverable: text,
})
const experience = z.object({
  ...Object.fromEntries(
    Object.keys(experienceLabels).map((k) => [k, text.max(2500).optional()]),
  ),
  resume: text.max(12000).optional(),
})
export const insightSchema = z.object({
  id,
  created: day,
  kind: z.enum(['meeting', 'product', 'quote', 'idea', 'friend']),
  polished: text.max(6000).optional(),
  reflection: text.max(6000).optional(),
  obsidian: insightLink.optional(),
  friend: z
    .object({
      name: text.max(80),
      impact: text.max(2000),
      thanks: z.enum(['none', 'pending', 'sent']),
      thankedOn: day.optional(),
    })
    .optional(),
  text: text.trim().min(1).max(6000),
  background: text.max(2500).optional(),
  source: text.max(1000).optional(),
  picture: text
    .max(150000)
    .regex(/^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$/)
    .optional(),
  tags: text.max(200).optional(),
  projectId: id.optional(),
  taskId: id.optional(),
  note: id.optional(),
  principle: text.max(2500).optional(),
  question: text.max(500).optional(),
  action: text.max(500).optional(),
  reviewOn: day.optional(),
  reviews: z.array(
    z.object({
      day,
      reflection: text.trim().min(1).max(2500),
      next: day.optional(),
    }),
  ),
})
const project = z
  .object({
    id,
    name: text,
    color: text,
    experience: experience.optional(),
    pinned: z.boolean().optional(),
    advancedOn: day.optional(),
    remindAfter: day.optional(),
    handovers: z
      .array(
        z.strictObject({
          day,
          from: text,
          to: text,
          summary: text.trim().min(1).max(1600),
          moved: z.array(text),
        }),
      )
      .optional(),
    returnPoint: z
      .strictObject({
        at: z.int().positive().max(8640000000000000),
        text: text.trim().min(1).max(500),
        next: text.trim().max(280),
        taskId: id.optional(),
        milestoneId: id.optional(),
        note: id.optional(),
        by: z.enum(['codex', 'workbuddy', 'model']).optional(),
      })
      .optional(),
    stages: z.array(text).min(1),
    stageIds: z.array(id).optional(),
    stage: z.int().min(0),
    stagePlans: record(
      z.object({ start: day, end: day }).refine((v) => v.start <= v.end),
    ).optional(),
    milestones: z.array(milestone).optional(),
    dueChanges: z
      .array(
        z.object({
          day,
          from: maybeDay,
          to: maybeDay,
          reason: text.trim().min(1).max(500),
        }),
      )
      .optional(),
    receipts: z
      .array(
        z.object({
          day,
          kind: z.enum(['received', 'revoked']),
          by: text.trim().min(1).max(120),
          evidence: text.trim().min(1).max(1500),
          delivery: text.min(1),
          due: day,
        }),
      )
      .optional(),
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
  waiting: z
    .object({
      contact: text.max(120),
      material: text.max(800),
      followUp: day.nullable().optional(),
    })
    .optional(),
  goalId: id.optional(),
  practice: z
    .object({ run: id, day, result: text.max(1200).optional() })
    .optional(),
  mutedInFamily: z.boolean().optional(),
  followingId: id.optional(),
  dependsOn: z.array(id).max(40).optional(),
  dependencyHold: z.enum(['doing', 'todo']).optional(),
  plannedEnd: hhmm.optional(),
  vaultCheck: vaultBinding.optional(),
  parentId: id.optional(),
  plannedFor: day.optional(),
  plannedTime: hhmm.optional(),
  scheduleHistory: z
    .array(
      z.object({
        day,
        from: maybeDay,
        to: maybeDay,
        field: z.enum(['plan', 'due']),
      }),
    )
    .max(30)
    .optional(),
  scheduledDue: day.optional(),
  skippedDates: z.array(day).max(30).optional(),
  workLog: z.array(logEntry).max(1000).optional(),
  workStamps: z
    .record(
      z.string().regex(/^[0-9a-f]{32}$/),
      z.strictObject({
        minutes: z.int().min(1).max(1440).optional(),
        origin: z.enum(['manual', 'codex', 'workbuddy', 'assistant']),
        at: z.int().positive().max(8640000000000000),
      }),
    )
    .optional(),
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
    practice: practiceSchema.optional(),
    knowledge: record(noteRecord).optional(),
    templates: record(
      z.strictObject({
        name: text.trim().min(1).max(60),
        stages: z
          .array(text.trim().min(1).max(120))
          .min(1)
          .max(60)
          .refine((a) => new Set(a).size === a.length),
      }),
    ).optional(),
    operations: record(operation).optional(),
    inbox: record(quickSchema).optional(),
    nowOnly: z.boolean().optional(),
    projects: z.array(project),
    insights: z.array(insightSchema).optional(),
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
    retiredWork: z.record(z.string().regex(/^[0-9a-f]{32}$/), day).optional(),
    reportDrafts: record(
      z.object({ title: text, body: text, at: z.int().nonnegative() }),
    ).optional(),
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
          achievedOn: maybeDay.optional(),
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
      w.insights || [],
      [...w.projects, ...w.topics],
      w.goals || [],
      ...w.projects.map((p) => p.milestones || []),
    ].every((rows) => new Set(rows.map((r) => r.id)).size === rows.length),
  )
  .refine(
    (w) =>
      w.projects.filter((p) => !p.archived && p.pinned).length <= 3 &&
      !dependencyIssue(w.tasks) &&
      Object.entries(w.knowledge || {}).every(
        ([name, r]) => !r.deleted || !Object.hasOwn(w.notes, name),
      ) &&
      new Set(w.tasks.flatMap((t) => (t.vaultCheck ? [t.vaultCheck.key] : [])))
        .size === w.tasks.filter((t) => t.vaultCheck).length &&
      w.tasks.every((t) => !t.vaultCheck || !t.repeat) &&
      new Set(
        w.tasks.flatMap((t) =>
          t.vaultCheck
            ? [JSON.stringify([t.vaultCheck.file, t.vaultCheck.title])]
            : [],
        ),
      ).size === w.tasks.filter((t) => t.vaultCheck).length &&
      w.tasks.every(
        (t) =>
          !t.plannedEnd ||
          (!!t.plannedFor && !!t.plannedTime && t.plannedTime < t.plannedEnd),
      ),
  )
  .transform((w) => reconcile(w))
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
