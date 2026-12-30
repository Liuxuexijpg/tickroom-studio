import { z } from 'zod'

// Only the fixed DeepSeek endpoint may use a remembered key.
export const modelName = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[A-Za-z0-9._-]+$/)
const apiKey = z
  .string()
  .trim()
  .min(1)
  .max(512)
  .regex(/^[!-~]+$/)
const revision = z.uuid()
export const modelSecret = z.strictObject({ model: modelName, key: apiKey })
export const modelChange = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('save'),
    expected: revision.nullable(),
    model: modelName,
    key: apiKey.optional(),
  }),
  z.strictObject({ kind: z.literal('forget'), expected: revision }),
])
export const savedRequest = z.strictObject({
  revision,
  model: modelName,
  instruction: z.string().min(1).max(10000),
  input: z.string().max(500000),
  jsonOutput: z.literal(true).optional(),
  simpleSummary: z.literal(true).optional(),
})
export type ModelChange = z.infer<typeof modelChange>
export type ModelSecret = z.infer<typeof modelSecret>
export type ModelInfo = {
  available: boolean
  revision: string | null
  model?: string
  locked?: boolean
}
export const emptyModel = (available: boolean): ModelInfo => ({
  available,
  revision: null,
})
