import {
  existsSync,
  readFileSync,
  writeFileSync,
  renameSync,
  unlinkSync,
} from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { z } from 'zod'
import type { Preferences } from '../src/domain/runtime.ts'

const schema = z
  .object({
    closeToTray: z.boolean().default(true),
    notifications: z.boolean().default(true),
    hideDetails: z.boolean().default(true),
    reviewIdle: z.boolean().default(false),
    autoCheck: z.boolean().default(true),
  })
  .strict()
type Settings = z.infer<typeof schema>

export function writeLocal(file: string, value: unknown) {
  const stage = file + '.' + randomUUID() + '.tmp'
  try {
    writeFileSync(stage, JSON.stringify(value, null, 2), {
      encoding: 'utf8',
      flag: 'wx',
      flush: true,
    })
    renameSync(stage, file)
  } catch (error) {
    try {
      unlinkSync(stage)
    } catch {
      /* No temporary file was created. */
    }
    throw error
  }
}

export class DevicePreferences {
  private file: string
  private saved: Settings
  warning = ''
  constructor(profile: string) {
    this.file = join(profile, 'desktop.json')
    try {
      this.saved = schema.parse(
        existsSync(this.file)
          ? JSON.parse(readFileSync(this.file, 'utf8'))
          : {},
      )
    } catch {
      this.saved = schema.parse({
        notifications: false,
        autoCheck: false,
        closeToTray: false,
      })
      this.warning = '桌面偏好读取失败，已暂停后台功能。请在设置中重新选择。'
    }
  }
  get value() {
    return { ...this.saved }
  }
  change(name: Exclude<keyof Preferences, 'startOnLogin'>, value: boolean) {
    if (!Object.hasOwn(this.saved, name) || typeof value !== 'boolean')
      throw Error('未知的桌面选项。')
    const next = schema.parse({ ...this.saved, [name]: value })
    writeLocal(this.file, next)
    this.saved = next
    this.warning = ''
  }
}
