import { scrypt, randomBytes, timingSafeEqual, createHash } from 'node:crypto'
import { z } from 'zod'
import type { Account } from './data.ts'
export const credentials = z
  .object({
    name: z
      .string()
      .trim()
      .min(2)
      .max(40)
      .regex(/^[\p{L}\p{N}._-]+$/u),
    password: z.string().min(12).max(160),
    code: z.string().max(100).optional(),
  })
  .strict()
export const cookieName = '__Host-tickroom'
export const cookieOptions = {
  path: '/',
  httpOnly: true,
  secure: true,
  sameSite: 'strict' as const,
}
export const random = () => randomBytes(32).toString('hex')
export const digest = (value: string) =>
  createHash('sha256').update(value).digest('hex')
export const matches = (a: string, b: string) =>
  /^[a-f0-9]{64}$/.test(a) &&
  /^[a-f0-9]{64}$/.test(b) &&
  timingSafeEqual(Buffer.from(a), Buffer.from(b))
export function derive(text: string, salt: string) {
  return new Promise<string>((resolve, reject) => {
    scrypt(
      text,
      salt,
      32,
      { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 },
      (error, key) => {
        if (error) reject(error)
        else resolve(key.toString('hex'))
      },
    )
  })
}
export async function authenticate(
  account: Account,
  name: string,
  password: string,
) {
  const hash = await derive(password, account.salt)
  return matches(hash, account.password_hash) && name === account.name
}
export function loginLimiter() {
  const attempts = new Map<string, { count: number; until: number }>()
  let busy = 0
  return {
    allow(ip: string) {
      const now = Date.now()
      for (const [key, item] of attempts)
        if (item.until <= now) attempts.delete(key)
      const entry = attempts.get(ip) || { count: 0, until: now + 600000 }
      if (busy >= 2 || attempts.size >= 2048 || entry.count >= 8) return false
      entry.count++
      attempts.set(ip, entry)
      busy++
      return true
    },
    release(ip: string, success: boolean) {
      busy--
      if (success) attempts.delete(ip)
    },
  }
}
