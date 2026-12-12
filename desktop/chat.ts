import { z } from 'zod'
import { chat, type Connection } from '../src/features/ai/client.ts'
const request = z.object({
  id: z.uuid(),
  config: z.object({
    provider: z.enum(['deepseek', 'local']),
    baseUrl: z.string().max(2048),
    model: z.string().trim().min(1).max(256),
  }),
  key: z.string().max(8192),
  instruction: z.string().min(1).max(10000),
  input: z.string().max(2000000),
})
const pending = new Map<string, AbortController>()

// This service only accepts a bounded Chat Completions payload, no custom methods, headers or redirects.
export async function chatRequest(
  id: string,
  config: Connection,
  key: string,
  instruction: string,
  input: string,
) {
  const parsed = request.safeParse({ id, config, key, instruction, input })
  if (!parsed.success) throw Error('请求格式无效或文本过长，请缩短输入。')
  if (pending.size >= 4 || pending.has(id)) throw Error('请等待当前请求结束。')
  const controller = new AbortController()
  pending.set(id, controller)
  const timer = setTimeout(() => controller.abort(), 125000)
  try {
    return await chat(
      parsed.data.config,
      key,
      instruction,
      input,
      controller.signal,
    )
  } finally {
    clearTimeout(timer)
    pending.delete(id)
  }
}
export function cancelChat(id: string) {
  pending.get(id)?.abort()
  return true
}
export function cancelAll() {
  for (const controller of pending.values()) controller.abort()
}
