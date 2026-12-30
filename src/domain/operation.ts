import { z } from 'zod'
import { assistant } from './agent.ts'
const v = z.string().max(240)
const diff = z.strictObject({
  type: z.enum(['task', 'project', 'clock']),
  key: z.string().min(1),
  title: v,
  fields: z
    .array(
      z.strictObject({ field: z.string().max(200), label: v, from: v, to: v }),
    )
    .max(80),
})
export const operation = z.strictObject({
  at: z.int().positive().max(8640000000000000),
  client: z.union([assistant, z.literal('model')]),
  heading: v,
  changes: z.array(diff).max(100),
})
export type Operation = z.infer<typeof operation>
