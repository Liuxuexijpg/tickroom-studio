import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { cloudAddress } from '../src/domain/cloudAddress.ts'
import { dateKey } from '../src/domain/dates.ts'
import type { DayPlan } from '../src/domain/runtime.ts'
import type { Notice } from './reminders.ts'
import { writeLocal } from './preferences.ts'

const clock = z.union([
  z.literal(''),
  z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
])
const routine = z
  .strictObject({
    morning: clock,
    evening: clock,
    weekdaysOnly: z.boolean(),
    ideaKey: z.boolean().optional(),
    planKey: z.boolean().optional(),
  })
  .refine((d) => !d.morning || !d.evening || d.morning < d.evening)
const settings = z.strictObject({
  routine: routine.default({ morning: '', evening: '', weekdaysOnly: true }),
  home: z
    .strictObject({
      origin: z.string().transform((s) => cloudAddress(s)),
      owner: z.string().regex(/^[a-f0-9]{64}$/),
    })
    .optional(),
})
export function accountTag(identity: string) {
  if (typeof identity !== 'string' || !identity || identity.length > 512)
    throw Error('请先登录个人云。')
  return createHash('sha256').update(identity).digest('hex')
}
export class DaySettings {
  private file: string
  private saved = settings.parse({})
  warning = ''
  constructor(profile: string) {
    this.file = join(profile, 'day-settings.json')
    try {
      if (existsSync(this.file))
        this.saved = settings.parse(JSON.parse(readFileSync(this.file, 'utf8')))
    } catch {
      this.warning = '无法读取原启动偏好，请重新选择工作区和开工提醒。'
    }
  }
  get owner() {
    return this.saved.home?.owner
  }
  get home() {
    return this.saved.home?.origin
  }
  get plan() {
    return { ...this.saved.routine }
  }
  status(host: string, identity: string) {
    if (!this.saved.home || this.home !== host) return 'other'
    return this.saved.home.owner === accountTag(identity)
      ? 'current'
      : 'different'
  }
  private save(next: z.infer<typeof settings>) {
    writeLocal(this.file, next)
    this.saved = next
    this.warning = ''
  }
  setHome(origin?: string, identity?: string) {
    this.save({
      ...this.saved,
      home:
        origin === undefined
          ? undefined
          : { origin: cloudAddress(origin), owner: accountTag(identity || '') },
    })
  }
  setPlan(raw: unknown) {
    const parsed = routine.safeParse(raw)
    if (!parsed.success) throw Error('请检查时间，收工应晚于开工。')
    this.save({ ...this.saved, routine: parsed.data })
  }
}
// At most one prompt per slot and day. Late starts shouldn't replay a morning alert.
export function dayNotices(plan: DayPlan, now = new Date()): Notice[] {
  if (plan.weekdaysOnly && [0, 6].includes(now.getDay())) return []
  const minutes = now.getHours() * 60 + now.getMinutes()
  const result: Notice[] = []
  for (const slot of ['morning', 'evening'] as const) {
    if (!plan[slot]) continue
    const [h, m] = plan[slot].split(':').map(Number)
    const age = minutes - (h * 60 + m)
    if (age < 0 || age >= 45) continue
    const am = slot === 'morning'
    result.push({
      key: 'day-' + dateKey(now) + '-' + slot,
      title: am
        ? '开工了，看看今天先做哪一件。'
        : '今天做了什么？核对工作记录，顺手整理一份日报。',
      intent: { kind: am ? 'studio' : 'workCapture' },
    })
  }
  return result.slice(-1)
}
