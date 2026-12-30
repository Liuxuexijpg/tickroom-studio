import { BrowserWindow, screen, powerMonitor } from 'electron'
import { join } from 'node:path'
import { readFileSync, existsSync } from 'node:fs'
import { z } from 'zod'
import type { WidgetSummary } from '../src/domain/companion.ts'
import { writeLocal } from './preferences.ts'

const prefs = z.strictObject({
  enabled: z.boolean(),
  x: z.int().optional(),
  y: z.int().optional(),
})
const summary = z.strictObject({
  title: z.string().max(180),
  remaining: z.number().min(0).max(86400),
  phase: z.enum(['idle', 'running', 'paused', 'done']),
  due: z.int().nonnegative(),
  completed: z.int().nonnegative(),
  pending: z.int().nonnegative(),
})
const width = 336,
  height = 100
const url = 'tickroom://app/capsule.html'
export class FloatingDesk {
  private file: string
  private config: z.infer<typeof prefs> = { enabled: false }
  private win?: BrowserWindow
  private interval?: NodeJS.Timeout
  private positionTimer?: NodeJS.Timeout
  private generation = 0
  private blocked = new Set<string>()
  private query: () => Promise<unknown>
  private act: (action: string) => void
  private cloud: () => boolean
  private ready = false
  warning = ''
  constructor(
    profile: string,
    query: () => Promise<unknown>,
    act: (action: string) => void,
    cloud: () => boolean,
  ) {
    this.file = join(profile, 'floating.json')
    this.query = query
    this.act = act
    this.cloud = cloud
    try {
      if (existsSync(this.file))
        this.config = prefs.parse(JSON.parse(readFileSync(this.file, 'utf8')))
    } catch {
      this.warning = '无法读取悬浮工作台设置。'
    }
    powerMonitor.on('lock-screen', this.lock)
    powerMonitor.on('suspend', this.sleep)
    powerMonitor.on('resume', this.wake)
    powerMonitor.on('unlock-screen', this.unlock)
    screen.on('display-removed', this.relocate)
    screen.on('display-metrics-changed', this.relocate)
    this.open()
  }
  get enabled() {
    return this.config.enabled
  }
  change(value: boolean) {
    if (typeof value !== 'boolean') throw Error('无效的悬浮工作台设置。')
    this.remember()
    const next = { ...this.config, enabled: value }
    writeLocal(this.file, next)
    this.config = next
    this.warning = ''
    if (value) this.open()
    else this.close()
  }
  private lock = () => this.pause('lock')
  private sleep = () => this.pause('sleep')
  private wake = () => this.resume('sleep')
  private unlock = () => this.resume('lock')
  private pause(key: string) {
    this.blocked.add(key)
    this.close()
  }
  private resume(key: string) {
    this.blocked.delete(key)
    this.open()
  }
  private point() {
    const { x, y } = this.config
    const area = (
      x === undefined || y === undefined
        ? screen.getPrimaryDisplay()
        : screen.getDisplayMatching({ x, y, width, height })
    ).workArea
    return {
      x: Math.max(
        area.x,
        Math.min(
          area.x + area.width - width,
          x ?? area.x + area.width - width - 22,
        ),
      ),
      y: Math.max(
        area.y,
        Math.min(area.y + area.height - height, y ?? area.y + 60),
      ),
    }
  }
  private relocate = () => {
    const { x, y } = this.point()
    this.win?.setPosition(x, y)
  }
  private remember() {
    if (!this.win || this.win.isDestroyed()) return
    const [x, y] = this.win.getPosition()
    if (x === this.config.x && y === this.config.y) return
    this.config = { ...this.config, x, y }
    try {
      writeLocal(this.file, this.config)
    } catch {
      this.warning = '未保存悬浮工作台位置。'
    }
  }
  private close() {
    this.generation++
    this.ready = false
    clearInterval(this.interval)
    clearTimeout(this.positionTimer)
    this.remember()
    const win = this.win
    this.win = undefined
    if (win && !win.isDestroyed()) win.destroy()
  }
  private dismiss() {
    try {
      this.change(false)
    } catch {
      this.close()
      this.warning = '已临时关闭悬浮工作台，设置未保存。'
    }
  }
  private open() {
    if (this.blocked.size || this.win || !this.enabled) return
    const win = new BrowserWindow({
      ...this.point(),
      width,
      height,
      show: false,
      frame: false,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      autoHideMenuBar: true,
      backgroundColor: '#eff5ff',
      webPreferences: {
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        webviewTag: false,
        devTools: false,
        preload: join(__dirname, 'widget-preload.cjs'),
      },
    })
    this.win = win
    const web = win.webContents
    web.setWindowOpenHandler(() => ({ action: 'deny' }))
    web.on('will-navigate', (event) => event.preventDefault())
    web.on('will-redirect', (event) => event.preventDefault())
    web.on('ipc-message', (event, channel, action) => {
      if (
        web.getURL() !== url ||
        channel !== 'capsule:act' ||
        event.senderFrame !== web.mainFrame ||
        this.win !== win ||
        typeof action !== 'string'
      )
        return
      if (action === 'dismiss') this.dismiss()
      else this.act(action)
    })
    win.on('move', () => {
      clearTimeout(this.positionTimer)
      this.positionTimer = setTimeout(() => this.remember(), 350)
    })
    win.on('close', (event) => {
      if (win === this.win) {
        event.preventDefault()
        this.dismiss()
      }
    })
    void win
      .loadURL(url)
      .then(() => {
        if (this.win !== win || win.isDestroyed()) return
        this.ready = true
        win.showInactive()
        void this.refresh()
        this.interval = setInterval(() => void this.refresh(), 5000)
      })
      .catch(() => {
        if (this.win === win) {
          this.close()
          this.warning = '未能打开悬浮工作台，请重新开启。'
        }
      })
  }
  async refresh(clear = false) {
    const win = this.win
    if (!this.ready || !win || win.isDestroyed()) return
    const generation = ++this.generation
    if (clear) win.webContents.send('capsule:state', null, this.cloud())
    const result = summary.safeParse(await this.query().catch(() => null))
    if (generation !== this.generation || this.win !== win || win.isDestroyed())
      return
    const value: WidgetSummary | null = result.success ? result.data : null
    win.webContents.send('capsule:state', value, this.cloud())
  }
  dispose() {
    this.close()
    powerMonitor.off('lock-screen', this.lock)
    powerMonitor.off('suspend', this.sleep)
    powerMonitor.off('resume', this.wake)
    powerMonitor.off('unlock-screen', this.unlock)
    screen.off('display-removed', this.relocate)
    screen.off('display-metrics-changed', this.relocate)
  }
}
