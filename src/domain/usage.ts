import { z } from 'zod'
import { dateKey, offsetDate } from './dates.ts'
import type { WorkClip } from './workCapture.ts'

export const appName = z
  .string()
  .trim()
  .min(1)
  .max(90)
  .regex(/^[\p{L}\p{N} _().+\-]+$/u)
export const useDay = z.strictObject({
  day: z.iso.date(),
  apps: z
    .array(z.strictObject({ app: appName, seconds: z.int().min(1).max(90000) }))
    .max(300),
})
export const usageState = z.strictObject({
  enabled: z.boolean(),
  paused: z.boolean(),
  hidden: z.array(appName).max(150),
  days: z.array(useDay).max(31),
})
export type UseDay = z.infer<typeof useDay>
export type Usage = z.infer<typeof usageState>
export type UsageView = Usage & { warning: string }
export const usageCommand = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('enabled'), value: z.boolean() }),
  z.strictObject({ kind: z.literal('pause'), value: z.boolean() }),
  z.strictObject({
    kind: z.literal('exclude'),
    app: appName,
    value: z.boolean(),
  }),
  z.strictObject({ kind: z.literal('clear') }),
])
export type UsageCommand = z.infer<typeof usageCommand>
export function emptyUsage(): Usage {
  return { enabled: false, paused: false, hidden: [], days: [] }
}
export function normalizedApp(raw: string) {
  const result = appName.safeParse(
    raw
      .trim()
      .replace(/\.exe$/i, '')
      .toLowerCase(),
  )
  return result.success ? result.data : ''
}
const skip = new Set([
  'lockapp',
  'logonui',
  'dwm',
  'shellexperiencehost',
  'searchhost',
  'startmenuexperiencehost',
  'applicationframehost',
  'tickroom studio',
  'electron',
  'system',
  'taskmgr',
  'taskhostw',
  'credentialuibroker',
  '1password',
  'bitwarden',
  'keepass',
  'keepassxc',
])
export function displayApp(app: string) {
  const names: Record<string, string> = {
    code: 'VS Code',
    idea64: 'IntelliJ IDEA',
    webstorm64: 'WebStorm',
    codex: 'Codex',
    workbuddy: 'WorkBuddy',
    dsh: 'DSH',
    msedge: 'Edge',
    chrome: 'Chrome',
    obsidian: 'Obsidian',
    wechat: '微信',
    weixin: '微信',
    wxwork: '企业微信',
    powerpnt: 'PowerPoint',
    winword: 'Word',
    excel: 'Excel',
    devenv: 'Visual Studio',
    cursor: 'Cursor',
    wps: 'WPS',
  }
  return Object.hasOwn(names, app) ? names[app] : app
}
export const usageTime = (seconds: number) => {
  const minutes = Math.floor(seconds / 60) % 60
  const hours = Math.floor(seconds / 3600)
  return seconds < 60
    ? '不到 1 分钟'
    : [hours ? hours + ' 小时' : '', minutes ? minutes + ' 分钟' : '']
        .filter(Boolean)
        .join(' ')
}
export function recentDays(state: Usage, now: number) {
  const first = offsetDate(-13, new Date(now)),
    last = dateKey(new Date(now))
  return state.days.filter((d) => d.day >= first && d.day <= last)
}
export function aggregateUsage(days: UseDay[]) {
  const totals = new Map<string, number>()
  for (const row of days)
    for (const x of row.apps)
      totals.set(x.app, (totals.get(x.app) || 0) + x.seconds)
  return [...totals]
    .map(([app, seconds]) => ({ app, seconds }))
    .sort((a, b) => b.seconds - a.seconds || a.app.localeCompare(b.app))
}
export function usageClues(day: UseDay | undefined, clips: WorkClip[]) {
  const seen = new Set(clips.map((c) => c.source))
  return (day ? aggregateUsage([day]) : [])
    .filter((x) => x.seconds >= 300)
    .map((x) => {
      const source = (['codex', 'workbuddy', 'dsh'] as const).find(
        (a) => a === x.app,
      )
      const represented = !!source && seen.has(source)
      return { ...x, represented, label: displayApp(x.app) }
    })
}

// Only adjacent observations of the same process count. Sleep, lock, idle, a clock
// jump and a switch of foreground application all break the current interval.
export class UsageLedger {
  state: Usage
  private last?: { app: string; at: number }
  constructor(input: unknown = emptyUsage(), now = Date.now()) {
    this.state = usageState.parse(input)
    this.state.days = recentDays(this.state, now)
  }
  reset() {
    this.last = undefined
  }
  sample(raw: string, now: number, active = true) {
    const app = normalizedApp(raw)
    const prev = this.last
    this.reset()
    if (
      !this.state.enabled ||
      this.state.paused ||
      !active ||
      !app ||
      skip.has(app) ||
      this.state.hidden.includes(app)
    )
      return false
    this.last = { app, at: now }
    if (!prev || prev.app !== app || now - prev.at > 15000 || now <= prev.at)
      return false
    const delta = Math.floor((now - prev.at) / 1000)
    if (!delta) return false
    const today = dateKey(new Date(now))
    if (dateKey(new Date(prev.at)) !== today) return false
    const days = recentDays(this.state, now)
    const day = days.find((d) => d.day === today) || { day: today, apps: [] }
    if (!days.includes(day)) days.push(day)
    const row = day.apps.find((x) => x.app === app)
    if (row) row.seconds = Math.min(90000, row.seconds + delta)
    else if (day.apps.length < 300) day.apps.push({ app, seconds: delta })
    this.state.days = days
    return true
  }
  change(raw: unknown) {
    const action = usageCommand.parse(raw)
    this.reset()
    switch (action.kind) {
      case 'enabled':
        this.state.enabled = action.value
        this.state.paused = false
        break
      case 'pause':
        this.state.paused = action.value
        break
      case 'clear':
        this.state.days = []
        break
      case 'exclude': {
        const app = normalizedApp(action.app)
        if (!app) throw Error('请填写进程名，例如 chrome。')
        const hidden = new Set(this.state.hidden)
        if (action.value) hidden.add(app)
        else hidden.delete(app)
        if (hidden.size > 150) throw Error('排除列表已满。')
        this.state.hidden = [...hidden]
        if (action.value)
          this.state.days = this.state.days
            .map((d) => ({ ...d, apps: d.apps.filter((x) => x.app !== app) }))
            .filter((d) => d.apps.length)
      }
    }
  }
}
