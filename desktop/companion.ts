import { createHash, randomUUID } from 'node:crypto'
import { powerMonitor, type BrowserWindow } from 'electron'
import { IdleDetector, idleLimit, type IdleRange } from '../src/domain/idle.ts'
import { cloudTarget, matchesCloudWindow } from './cloud.ts'
import { AssistantServer } from './assistantServer.ts'
import { UsageCollector } from './usage.ts'
import { TrayDesk } from './dock.ts'
import { FloatingDesk } from './widget.ts'
import type { DaySettings } from './routine.ts'
import type { LocalStorage } from './locations.ts'
import { assistant, type Assistant, type Answer } from '../src/domain/agent.ts'
import type { CompanionInfo, DeskQuery } from '../src/domain/companion.ts'
import type { DayAction } from '../src/domain/runtime.ts'

const unavailable: Answer = {
  ok: false,
  error:
    '请在刻间打开常用工作区并确认已登录原账号、已完成同步。不会切换到其他工作区。',
}
export function createCompanion(
  main: BrowserWindow,
  profile: string,
  isolated: boolean,
  storage: LocalStorage,
  days: DaySettings,
  hidden: () => boolean,
  idleEnabled: () => boolean,
  resume: (action: DayAction) => void,
  capture: () => void,
) {
  const scope = () =>
    createHash('sha256')
      .update(
        JSON.stringify(
          days.home ? [days.home, days.owner] : ['local', storage.db.file],
        ),
      )
      .digest('hex')
  let current = scope()
  let lastHome = days.home
  let privateMode = hidden()
  let stopped = false
  const requests = new Set<() => void>()
  const target = (home?: string) => (home ? cloudTarget(home) : main)
  function reset(home?: string, client?: Assistant) {
    for (const cancel of requests) cancel()
    const window = target(home)
    if (window && !window.isDestroyed() && !window.webContents.isDestroyed())
      window.webContents.send('companion:reset', client)
  }
  async function ask(query: DeskQuery): Promise<Answer> {
    const host = days.home,
      win = target(host),
      stamp = scope()
    if (
      stopped ||
      !win ||
      win.isDestroyed() ||
      stamp !== current ||
      requests.size >= 10
    )
      return unavailable
    const web = win.webContents
    const expected = host ? host + '/' : 'tickroom://app/'
    if (web.isDestroyed() || web.getURL() !== expected) return unavailable
    const ticket = randomUUID()
    return new Promise((resolve) => {
      let delivered = false
      function finish(result: Answer) {
        if (!requests.delete(cancel)) return
        clearTimeout(timer)
        if (!web.isDestroyed()) web.off('ipc-message', listen)
        resolve(result)
      }
      const cancel = () => finish(unavailable)
      const timer = setTimeout(
        cancel,
        query.kind === 'dockChange' ? 16000 : 3900,
      )
      requests.add(cancel)
      function listen(
        event: Electron.IpcMainEvent,
        channel: string,
        ...args: unknown[]
      ) {
        if (
          args[0] !== ticket ||
          event.senderFrame !== web.mainFrame ||
          event.sender !== web
        )
          return
        if (
          stamp !== scope() ||
          web.getURL() !== expected ||
          win?.isDestroyed() ||
          (host
            ? !win || !matchesCloudWindow(host, win, args[1])
            : args[1] !== 'local')
        )
          return cancel()
        if (channel === 'companion:ready' && !delivered) {
          delivered = true
          web.send('companion:call', ticket, query)
        } else if (channel === 'companion:answer' && delivered) {
          const result = args[2] as Answer
          if (
            typeof result?.ok !== 'boolean' ||
            JSON.stringify(result).length > 180000 ||
            (!result.ok && typeof result.error !== 'string')
          )
            return cancel()
          finish(result)
        }
      }
      web.on('ipc-message', listen)
      web.send('companion:offer', ticket)
    })
  }

  const detector = new IdleDetector()
  let checking = false
  let sleepAt = 0
  const locked = () => {
    if (idleEnabled() && !sleepAt) sleepAt = Date.now()
  }
  const resumed = () => {
    if (!sleepAt) return
    const start = sleepAt
    sleepAt = 0
    if (!idleEnabled()) return
    const to = Date.now()
    detector.reset()
    if (to - start >= idleLimit) void checkRange({ from: start, to })
  }
  async function checkRange(range: IdleRange) {
    const expected = scope()
    if (stopped || checking || !idleEnabled()) return
    checking = true
    try {
      // The renderer returns only time ranges; no titles or paths are needed.
      const answer = await ask({ kind: 'focusSegments' })
      if (
        !answer.ok ||
        !Array.isArray(answer.value) ||
        scope() !== expected ||
        !idleEnabled()
      )
        return
      if (
        !answer.value.some(
          (row) =>
            Array.isArray(row) && row[0] < range.to && row[1] > range.from,
        )
      )
        return
      await ask({ kind: 'idle', range })
    } finally {
      checking = false
    }
  }
  function sample() {
    if (stopped || sleepAt || !idleEnabled()) {
      detector.reset()
      return
    }
    try {
      const range = detector.observe(
        scope(),
        Date.now(),
        powerMonitor.getSystemIdleTime(),
      )
      if (range) void checkRange(range)
    } catch {
      detector.reset()
    }
  }
  const monitor = setInterval(sample, 10000)
  powerMonitor.on('suspend', locked)
  powerMonitor.on('lock-screen', locked)
  powerMonitor.on('resume', resumed)
  powerMonitor.on('unlock-screen', resumed)
  sample()

  const usage = new UsageCollector(profile, isolated)
  const agents = new AssistantServer(profile, scope, async (call) => {
    const reply = await ask({ kind: 'assistant', call })
    if (reply.ok && call.tool.name.startsWith('propose_')) void widget.refresh()
    return reply
  })
  const trayDesk = new TrayDesk(
    ask,
    hidden,
    () => !!days.home,
    resume,
    isolated,
  )
  const widget = new FloatingDesk(
    profile,
    async () => {
      const result = await ask({ kind: 'summary', hideDetails: hidden() })
      return result.ok ? result.value : null
    },
    (action) => {
      switch (action) {
        case 'quickDesk':
          trayDesk.toggle()
          break
        case 'studio':
        case 'insight':
        case 'extraWork':
        case 'assistantInbox':
          resume(action)
          break
        case 'focus':
          resume('focusNow')
          break
        case 'workCapture':
          capture()
          break
      }
    },
    () => !!days.home,
  )
  void agents.start()
  function invalidate() {
    const changed = current !== scope()
    if (changed || !idleEnabled()) {
      detector.reset()
      sleepAt = 0
    }
    if (changed) {
      reset(lastHome)
      current = scope()
      lastHome = days.home
      agents.invalidate()
    }
    if (privateMode !== hidden() || changed) {
      privateMode = hidden()
      trayDesk.close()
      void widget.refresh(true)
    }
  }
  function info(): CompanionInfo {
    invalidate()
    const detail = agents.info
    return {
      ...detail,
      home: days.home,
      widget: widget.enabled,
      warning: [detail.warning, widget.warning].filter(Boolean).join(' '),
    }
  }
  return {
    invalidate,
    trayDesk: () => trayDesk.toggle(),
    info,
    usage: (command?: unknown) =>
      command === undefined ? usage.read() : usage.change(command),
    widget(value: boolean) {
      widget.change(value)
      return info()
    },
    toggle() {
      try {
        widget.change(!widget.enabled)
      } catch {
        widget.warning = '设置未保存，请确认本机目录可写。'
      }
    },
    async assistant(raw: unknown, enabled: boolean, readOnly = false) {
      const client = assistant.parse(raw)
      if (typeof enabled !== 'boolean' || typeof readOnly !== 'boolean')
        throw Error('无效的连接状态。')
      invalidate()
      try {
        await agents.change(client, enabled, readOnly)
      } finally {
        reset(days.home, agents.warning ? undefined : client)
      }
      return info()
    },
    dispose() {
      stopped = true
      clearInterval(monitor)
      powerMonitor.off('suspend', locked)
      powerMonitor.off('lock-screen', locked)
      powerMonitor.off('resume', resumed)
      powerMonitor.off('unlock-screen', resumed)
      for (const cancel of requests) cancel()
      agents.dispose()
      trayDesk.dispose()
      widget.dispose()
      usage.dispose()
    },
  }
}
