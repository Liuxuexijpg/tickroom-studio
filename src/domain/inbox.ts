import { z } from 'zod'
export const quickSchema = z.object({
  text: z.string().trim().min(1).max(500),
  at: z.int().nonnegative(),
})
export type Thought = z.infer<typeof quickSchema>
