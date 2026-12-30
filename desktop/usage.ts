import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, powerMonitor } from 'electron'
import { writeLocal } from './preferences.ts'
import { UsageLedger, recentDays } from '../src/domain/usage.ts'
export class UsageCollector {
  private file: string
  private ledger = new UsageLedger()
  private pruneTimer: NodeJS.Timeout
  private dirty = false
  private timer?: NodeJS.Timeout
  private child?: ChildProcessWithoutNullStreams
  private warning = ''
  private locked = false
  private suspended = false
  private isolated: boolean
  private sampling = false
  private ticks = 0
  constructor(profile: string, isolated: boolean) {
    this.file = join(profile, 'app-time.json')
    this.isolated = isolated
    try {
      if (existsSync(this.file)) {
        const state = JSON.parse(readFileSync(this.file, 'utf8'))
        this.ledger = new UsageLedger(state)
        if (this.ledger.state.days.length !== state.days.length)
          writeLocal(this.file, this.ledger.state)
      }
    } catch {
      this.ledger = new UsageLedger()
      this.warning = '用时设置读取失败，已关闭统计。'
    }
    this.pruneTimer = setInterval(() => this.prune(), 60 * 60000)
    powerMonitor.on('lock-screen', this.lock)
    powerMonitor.on('unlock-screen', this.unlock)
    powerMonitor.on('suspend', this.sleep)
    powerMonitor.on('resume', this.wake)
    this.start()
  }
  private lock = () => {
    this.locked = true
    this.stop()
  }
  private sleep = () => {
    this.suspended = true
    this.stop()
  }
  private unlock = () => {
    this.locked = false
    this.start()
  }
  private wake = () => {
    this.suspended = false
    this.start()
  }
  private start() {
    if (
      this.isolated ||
      this.suspended ||
      this.locked ||
      this.child ||
      !this.ledger.state.enabled ||
      this.ledger.state.paused
    )
      return
    const file = join(
      app.isPackaged ? process.resourcesPath : __dirname,
      'tickroom-foreground.exe',
    )
    if (process.platform !== 'win32' || !existsSync(file)) {
      this.warning = '仅 Windows 桌面版可用，请检查应用统计组件。'
      return
    }
    const helper = spawn(file, [], { stdio: 'pipe', windowsHide: true })
    this.child = helper
    const failure = () => {
      if (this.child !== helper) return
      this.warning = '统计组件暂不可用，已停止新的统计。可暂停后再继续。'
      this.stop()
    }
    helper.once('error', failure)
    helper.once('exit', failure)
    helper.stdin.on('error', failure)
    helper.stdout.setEncoding('utf8')
    let buffer = ''
    helper.stdout.on('data', (s: string) => {
      if (this.child !== helper) return
      buffer += s
      const nl = buffer.indexOf('\n')
      if (buffer.length > 512) return failure()
      if (nl < 0) return
      this.sampling = false
      const name = buffer.slice(0, nl).trim()
      buffer = buffer.slice(nl + 1)
      if (this.ledger.sample(name, Date.now(), this.available()))
        this.dirty = true
      if (++this.ticks % 6 === 0) this.flush()
    })
    const tick = () => {
      if (this.sampling) return failure()
      if (!this.available()) return this.ledger.reset()
      this.sampling = true
      helper.stdin.write('sample\n')
    }
    this.timer = setInterval(tick, 10000)
    tick()
  }
  private available() {
    return (
      !this.suspended &&
      !this.locked &&
      powerMonitor.getSystemIdleState(180) === 'active'
    )
  }
  private flush() {
    if (!this.dirty) return
    try {
      writeLocal(this.file, this.ledger.state)
      this.dirty = false
    } catch {
      this.warning = '软件用时未写入本机，请检查存储空间。'
    }
  }
  private stop() {
    this.ledger.reset()
    clearInterval(this.timer)
    this.sampling = false
    const child = this.child
    this.child = undefined
    child?.stdin.end()
    this.flush()
  }
  private prune() {
    const state = this.ledger.state
    const days = recentDays(state, Date.now())
    if (days.length !== state.days.length) {
      state.days = days
      this.dirty = true
      this.flush()
    }
  }
  read() {
    this.prune()
    const state = this.ledger.state
    return {
      ...state,
      days: recentDays(state, Date.now()),
      warning: this.warning,
    }
  }
  change(raw: unknown) {
    const next = new UsageLedger(this.ledger.state)
    next.change(raw)
    this.stop()
    this.warning = ''
    this.ledger = next
    this.dirty = true
    this.flush()
    this.start()
    return this.read()
  }
  dispose() {
    clearInterval(this.pruneTimer)
    this.stop()
    powerMonitor.off('lock-screen', this.lock)
    powerMonitor.off('unlock-screen', this.unlock)
    powerMonitor.off('suspend', this.sleep)
    powerMonitor.off('resume', this.wake)
  }
}
