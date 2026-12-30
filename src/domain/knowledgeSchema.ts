import { z } from 'zod'
import { checkLabel } from './checkLines.ts'
const id = z
  .string()
  .min(1)
  .refine((x) => !(x in Object.prototype))
const ref = z.strictObject({
  type: z.enum(['project', 'stage', 'task', 'node', 'version']),
  project: id.optional(),
  item: id,
  node: id.optional(),
})
const history = z.strictObject({
  at: z.int().nonnegative(),
  body: z.string(),
  action: z.enum(['edit', 'manual', 'recover', 'check', 'remove']),
})
const link = z.strictObject({ task: id, title: checkLabel })
export const noteRecord = z.strictObject({
  refs: z.array(ref).max(80).optional(),
  checks: z
    .array(link)
    .max(100)
    .refine(
      (rows) =>
        new Set(rows.map((x) => x.title)).size === rows.length &&
        new Set(rows.map((x) => x.task)).size === rows.length,
    )
    .optional(),
  versions: z.array(history).max(20).optional(),
  deleted: z
    .strictObject({
      at: z.int().nonnegative(),
      body: z.string(),
      link: z.strictObject({ projectId: id, taskId: id.optional() }).optional(),
      topics: z.array(id),
    })
    .optional(),
})
export type Reference = z.infer<typeof ref>
export type Revision = z.infer<typeof history>
export type NoteRecord = z.infer<typeof noteRecord>
