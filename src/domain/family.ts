import { z } from 'zod'
import { nextDate, asDate } from './recurrence.ts'
import { dateKey } from './dates.ts'

const account = z.int().positive()
const revision = z.int().nonnegative()
const name = z.string().trim().min(1).max(40)
const day = z.iso.date()
export const familyInput = z.strictObject({
  title: z.string().trim().min(1).max(100),
  detail: z.string().trim().max(1000),
  assignee: account.nullable(),
  due: day,
  repeat: z.enum(['', 'daily', 'weekdays', 'weekly', 'monthly']),
})
const item = familyInput.extend({
  id: z.uuid(),
  author: account,
  anchorDay: z.int().min(1).max(31).optional(),
  completedBy: account.optional(),
  completedOn: day.optional(),
})
export const familySchema = z.strictObject({
  name,
  revision,
  members: z
    .array(z.strictObject({ id: account, name }))
    .min(1)
    .max(12),
  tasks: z.array(item).max(3000),
})
export const familyChange = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('create'), name, alias: name }),
  z.strictObject({ kind: z.literal('remove'), revision, member: account }),
  z.strictObject({ kind: z.literal('add'), revision, input: familyInput }),
  z.strictObject({
    kind: z.literal('edit'),
    revision,
    id: z.uuid(),
    input: familyInput,
  }),
  z.strictObject({ kind: z.literal('complete'), revision, id: z.uuid() }),
  z.strictObject({ kind: z.literal('delete'), revision, id: z.uuid() }),
  z.strictObject({ kind: z.literal('claim'), revision, id: z.uuid() }),
])
export type Family = z.infer<typeof familySchema>
export type FamilyInput = z.infer<typeof familyInput>
export type FamilyTask = Family['tasks'][number]
export type FamilyChange = z.infer<typeof familyChange>
export type FamilyView = {
  account: number
  family: Family | null
  canCreate: boolean
  invitations: { id: string; expires: string }[]
}
export function canEdit(task: FamilyTask, id: number) {
  return id === 1 || task.author === id
}
export function canFinish(task: FamilyTask, id: number) {
  return (
    !task.completedOn &&
    (!task.assignee || task.assignee === id || canEdit(task, id))
  )
}
export function changeFamily(
  space: Family,
  actor: number,
  cmd: Exclude<FamilyChange, { kind: 'create' }>,
  today = dateKey(),
): Family | null {
  if (
    !space.members.some((m) => m.id === actor) ||
    cmd.revision !== space.revision
  )
    return null
  const next = {
    ...space,
    revision: space.revision + 1,
    tasks: space.tasks.slice(),
  }
  if (cmd.kind === 'remove') {
    if (
      actor !== 1 ||
      cmd.member === 1 ||
      !space.members.some((m) => m.id === cmd.member)
    )
      return null
    next.members = space.members.filter((m) => m.id !== cmd.member)
    next.tasks = space.tasks.map((t) =>
      t.assignee === cmd.member && !t.completedOn
        ? { ...t, assignee: null }
        : t,
    )
    return next
  }
  if ('input' in cmd) {
    if (
      cmd.input.assignee !== null &&
      !space.members.some((m) => m.id === cmd.input.assignee)
    )
      return null
    if (
      cmd.input.repeat === 'weekdays' &&
      [0, 6].includes(asDate(cmd.input.due).getDay())
    )
      return null
  }
  if (cmd.kind === 'add') {
    next.tasks.push({ ...cmd.input, id: crypto.randomUUID(), author: actor })
    return next
  }
  const n = space.tasks.findIndex((t) => t.id === cmd.id)
  const current = space.tasks[n]
  if (!current) return null
  if (cmd.kind === 'claim') {
    if (current.completedOn || current.assignee) return null
    next.tasks[n] = { ...current, assignee: actor }
  } else if (cmd.kind === 'complete') {
    if (!canFinish(current, actor)) return null
    next.tasks[n] = { ...current, completedBy: actor, completedOn: today }
    if (current.repeat) {
      const anchorDay = current.anchorDay || asDate(current.due).getDate()
      const due = nextDate(
        { due: current.due, repeat: current.repeat, anchorDay },
        today,
      )
      next.tasks.push({ ...current, due, anchorDay, id: crypto.randomUUID() })
    }
  } else {
    if (!canEdit(current, actor)) return null
    if (cmd.kind === 'delete') next.tasks.splice(n, 1)
    else {
      if (current.completedOn) return null
      next.tasks[n] = {
        ...current,
        ...cmd.input,
        anchorDay:
          current.due === cmd.input.due && current.repeat === cmd.input.repeat
            ? current.anchorDay
            : undefined,
      }
    }
  }
  return next
}
