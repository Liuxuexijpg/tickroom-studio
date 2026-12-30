import { BrowserWindow, screen, powerMonitor } from 'electron'
import { join } from 'node:path'
import { z } from 'zod'
import { dockList, type DockList } from '../src/domain/dock.ts'
import type { DeskQuery } from '../src/domain/companion.ts'
import type { Answer } from '../src/domain/agent.ts'
import type { DayAction } from '../src/domain/runtime.ts'

const url = 'tickroom://app/dock.html'
const click = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('close') }),
  z.strictObject({ kind: z.literal('reveal') }),
  z.strictObject({ kind: z.literal('refresh') }),
  z.strictObject({
    kind: z.literal('open'),
    page: z.enum(['studio', 'inbox', 'wrapUp', 'learn']),
  }),
  z.strictObject({
    kind: z.literal('jot'),
    text: z.string().trim().min(1).max(500),
    id: z.uuid(),
  }),
  z.strictObject({
    kind: z.literal('row'),
    index: z.int().min(0).max(59),
    op: z.enum(['finish', 'timer']),
    revision: z.int().nonnegative(),
  }),
])
// The tray panel receives only a short snapshot. A renderer can refer to a row
// by its position in that exact snapshot, never an arbitrary task or account.
export class TrayDesk {
  private win?: BrowserWindow
  private revision = 0
  private blocked = new Set<string>()
  private timer?: NodeJS.Timeout
  constructor(
    private ask: (query: DeskQuery) => Promise<Answer>,
    private hidden: () => boolean,
    private cloud: () => boolean,
    private jump: (where: DayAction) => void,
    private isolated: boolean,
  ) {
    powerMonitor.on('lock-screen', this.lock)
    powerMonitor.on('suspend', this.sleep)
    powerMonitor.on('resume', this.wake)
    powerMonitor.on('unlock-screen', this.unlock)
  }
  private lock = () => {
    this.blocked.add('lock')
    this.close()
  }
  private sleep = () => {
    this.blocked.add('sleep')
    this.close()
  }
  private wake = () => {
    this.blocked.delete('sleep')
  }
  private unlock = () => {
    this.blocked.delete('lock')
  }
  close = () => {
    this.revision++
    clearInterval(this.timer)
    const win = this.win
    this.win = undefined
    if (win && !win.isDestroyed()) win.destroy()
  }
  toggle() {
    if (this.win) return this.close()
    if (this.blocked.size) return
    const cursor = screen.getCursorScreenPoint()
    const area = screen.getDisplayNearestPoint(cursor).workArea
    const width = Math.min(area.width, 380),
      height = Math.min(area.height, 465)
    const win = new BrowserWindow({
      width,
      height,
      x: Math.max(
        area.x,
        Math.min(cursor.x - width / 2, area.x + area.width - width - 8),
      ),
      y: Math.max(
        area.y,
        Math.min(cursor.y - height, area.y + area.height - height - 8),
      ),
      show: false,
      frame: false,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      backgroundColor: '#f7f9ff',
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        devTools: false,
        webviewTag: false,
        preload: join(__dirname, 'dock-preload.cjs'),
      },
    })
    this.win = win
    const web = win.webContents
    let revealed = false,
      busy = false,
      last: DockList | undefined
    const current = () =>
      this.win === win &&
      !win.isDestroyed() &&
      !web.isDestroyed() &&
      web.getURL() === url
    const send = (
      value?: DockList,
      message = '',
      result?: 'jot' | 'done' | 'error',
    ) => {
      if (!current()) return
      last = value
      web.send('dock:data', {
        value,
        cloud: this.cloud(),
        revision: ++this.revision,
        message,
        result,
      })
    }
    const refresh = async (command?: DeskQuery) => {
      if (!current() || busy) return
      busy = true
      try {
        let result: 'jot' | 'done' | 'error' | undefined
        let message = ''
        if (command?.kind === 'dockChange') {
          const ack = await this.ask(command)
          if (!current()) return
          if (ack.ok) {
            result = command.change.kind === 'jot' ? 'jot' : 'done'
            message =
              result === 'jot'
                ? '已放入收件箱'
                : command.change.kind === 'finish'
                  ? '已完成'
                  : '计时已更新'
          } else {
            result = 'error'
            message = '更改未确认，请到原工作区核对。'
          }
        }
        const hidden = this.hidden() && !revealed
        const response = await this.ask({ kind: 'dock', hideDetails: hidden })
        const parsed = response.ok && dockList.safeParse(response.value)
        const safe =
          parsed &&
          parsed.success &&
          parsed.data.hidden === hidden &&
          (!hidden || !parsed.data.items.length)
        send(
          safe && parsed && parsed.success ? parsed.data : undefined,
          message,
          result,
        )
      } catch {
        send(undefined, '请打开常用工作区核对。', 'error')
      } finally {
        busy = false
      }
    }
    web.setWindowOpenHandler(() => ({ action: 'deny' }))
    web.on('will-navigate', (e) => e.preventDefault())
    web.on('will-redirect', (e) => e.preventDefault())
    web.on('ipc-message', (event, channel, payload) => {
      if (
        channel !== 'dock:click' ||
        event.senderFrame !== web.mainFrame ||
        event.sender !== web ||
        !current()
      )
        return
      const safe = click.safeParse(payload)
      if (!safe.success) return
      const m = safe.data
      if (m.kind === 'close') return this.close()
      if (m.kind === 'open') {
        this.close()
        this.jump(m.page)
        return
      }
      if (busy) {
        web.send('dock:busy')
        return
      }
      if (m.kind === 'reveal') {
        revealed = !revealed
        void refresh()
        return
      }
      if (m.kind === 'refresh') {
        void refresh()
        return
      }
      if (!last) {
        void refresh()
        return
      }
      if (m.kind === 'jot') {
        void refresh({ kind: 'dockChange', change: m })
        return
      }
      if (m.revision !== this.revision || last.hidden || !last.items[m.index]) {
        void refresh()
        return
      }
      void refresh({
        kind: 'dockChange',
        change: { kind: m.op, item: last.items[m.index] },
      })
    })
    if (!this.isolated) win.on('blur', this.close)
    win.on('closed', () => {
      if (this.win === win) this.close()
    })
    void win
      .loadURL(url)
      .then(() => {
        if (!current()) return
        win.show()
        win.focus()
        void refresh()
        this.timer = setInterval(() => void refresh(), 12000)
      })
      .catch(() => {
        if (this.win === win) this.close()
      })
  }
  dispose() {
    this.close()
    powerMonitor.off('lock-screen', this.lock)
    powerMonitor.off('suspend', this.sleep)
    powerMonitor.off('resume', this.wake)
    powerMonitor.off('unlock-screen', this.unlock)
  }
}
