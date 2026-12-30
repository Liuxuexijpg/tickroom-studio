import {
  app,
  BrowserWindow,
  session,
  dialog,
  ipcMain,
  type IpcMainInvokeEvent,
} from 'electron'
import { showShelf, closeShelf } from './shelf.ts'
import { accountTag, type DaySettings } from './routine.ts'
import type { RuntimeIntent, DayAction } from '../src/domain/runtime.ts'
import { join } from 'node:path'
import { workBatch } from '../src/domain/workCapture.ts'
import { dateKey } from '../src/domain/dates.ts'
import { createHash, randomUUID } from 'node:crypto'
import { cloudAddress } from '../src/domain/cloudAddress.ts'

// The isolated cloud window accepts selected summaries and scoped assistant requests.
// It never receives the local profile or the local workspace IPC bridge.
const windows = new Map<string, BrowserWindow>()
// Keep an in-memory recipient for the lifetime of the target window, including
// a logout or reload. Do not let a new login inherit a pending handoff.
const recipients = new WeakMap<BrowserWindow, string>()
let currentHome: DaySettings | undefined
export function registerWindowActions(
  days: DaySettings,
  open: (intent?: RuntimeIntent) => void,
  publish: () => void,
  onEmpty: () => void,
) {
  currentHome = days
  const sender = (e: IpcMainInvokeEvent, focused = true) => {
    for (const [host, win] of windows) {
      if (
        win.isDestroyed() ||
        e.sender !== win.webContents ||
        e.senderFrame !== e.sender.mainFrame ||
        e.sender.getURL() !== host + '/' ||
        e.senderFrame?.url !== host + '/' ||
        (focused && !win.isFocused())
      )
        continue
      return { win, host }
    }
    throw Error('当前窗口不支持这项操作。')
  }
  ipcMain.handle('desk:files', (e, identity: string, raw: unknown) => {
    const { host, win } = sender(e)
    const valid = () => matchesCloudWindow(host, win, identity)
    return valid()
      ? showShelf(win, JSON.stringify([host, accountTag(identity)]), raw, valid)
      : false
  })
  ipcMain.handle('desk:close-files', (e) => {
    const { win } = sender(e, false)
    closeShelf(win)
  })
  ipcMain.handle('desk:status', (e, identity: string) => {
    const { host, win } = sender(e, false)
    const tag = accountTag(identity)
    if (!recipients.has(win)) recipients.set(win, tag)
    return {
      state: days.status(host, identity),
      switched: recipients.get(win) !== tag,
      version: app.getVersion(),
    }
  })
  ipcMain.handle('desk:open', (e, what: unknown, identity: string) => {
    const { host, win } = sender(e)
    if (what === 'workCapture') {
      if (
        !identity ||
        recipients.get(win) !== accountTag(identity) ||
        days.status(host, identity) === 'different'
      )
        return false
      open({ kind: 'workCapture', target: host })
    } else if (what === 'studio' || what === 'settings') open({ kind: what })
    else return false
    return true
  })
  let deciding = false
  ipcMain.handle('desk:remember', async (e, identity: string) => {
    const { host, win } = sender(e)
    if (
      deciding ||
      typeof identity !== 'string' ||
      !identity ||
      identity.length > 512
    )
      return false
    deciding = true
    try {
      const answer = await dialog.showMessageBox(win, {
        type: 'question',
        title: '常用工作区',
        message: '以后启动刻间时打开这个个人云？',
        detail:
          host +
          '\n只记住站点与账号标识。不会上传本机数据库。可在本机设置里改回。',
        buttons: ['设为启动工作区', '取消'],
        cancelId: 1,
        defaultId: 1,
        noLink: true,
      })
      if (answer.response !== 0 || sender(e, false).host !== host) return false
      days.setHome(host, identity)
      publish()
      return true
    } finally {
      deciding = false
    }
  })
  lastClosed = onEmpty
}
let lastClosed: (() => void) | undefined
export function cloudTarget(host: string) {
  const target = windows.get(host)
  if (
    target &&
    !target.isDestroyed() &&
    target.webContents.getURL() === host + '/'
  )
    return target
}
export function matchesCloudWindow(
  host: string,
  target: BrowserWindow,
  identity: unknown,
) {
  return (
    cloudTarget(host) === target &&
    typeof identity === 'string' &&
    !!identity &&
    identity.length <= 512 &&
    currentHome?.status(host, identity) === 'current' &&
    recipients.get(target) === accountTag(identity)
  )
}
export function showToday(host: string, action: DayAction) {
  const win = windows.get(host)
  if (win && !win.isDestroyed() && win.webContents.getURL() === host + '/')
    win.webContents.send('desk:today', action)
}
export function workDestinations() {
  return [...windows]
    .filter(
      ([host, win]) =>
        !win.isDestroyed() && win.webContents.getURL() === host + '/',
    )
    .map(([host]) => host)
}
export async function sendWork(input: string, raw: unknown) {
  const host = cloudAddress(input)
  const batch = workBatch.parse(raw)
  const win = windows.get(host)
  if (
    !win ||
    !recipients.has(win) ||
    win.isDestroyed() ||
    win.webContents.getURL() !== host + '/' ||
    batch.day !== dateKey()
  )
    throw Error('请先在刻间打开个人云并登录。')
  const target = win
  const web = win.webContents
  const ticket = randomUUID()
  return new Promise<boolean>((resolve, reject) => {
    let delivered = false
    const timer = setTimeout(() => complete(false), 6000)
    function complete(accepted: boolean) {
      clearTimeout(timer)
      if (!web.isDestroyed()) web.off('ipc-message', listen)
      if (!accepted)
        return reject(
          Error(
            '云端未接收。请确认是原账号且无弹窗。换过账号时，请关闭个人云窗口再重新打开。',
          ),
        )
      if (
        !target.isDestroyed() &&
        (target.isVisible() || target.isMinimized())
      ) {
        if (target.isMinimized()) target.restore()
        target.show()
        target.focus()
      }
      resolve(true)
    }
    function listen(
      event: Electron.IpcMainEvent,
      channel: string,
      ...args: unknown[]
    ) {
      if (
        args[0] !== ticket ||
        event.senderFrame !== web.mainFrame ||
        web.getURL() !== host + '/'
      )
        return
      if (channel === 'work:inbox-ready' && !delivered) {
        const who = args[1]
        if (
          typeof who !== 'string' ||
          !who ||
          who.length > 512 ||
          recipients.get(target) !== accountTag(who) ||
          currentHome?.status(host, who) === 'different'
        ) {
          complete(false)
          return
        }
        delivered = true
        web.send('work:delivery', ticket, batch)
      } else if (channel === 'work:received' && delivered)
        complete(args[1] === true)
    }
    web.on('ipc-message', listen)
    web.send('work:offer', ticket)
  })
}
export async function openCloudWindow(input: string, visible = true) {
  const host = cloudAddress(input)
  const existing = windows.get(host)
  if (existing && !existing.isDestroyed()) {
    if (visible) {
      if (existing.isMinimized()) existing.restore()
      existing.show()
      existing.focus()
    }
    return host
  }
  const partition =
    'persist:cloud-' + createHash('sha256').update(host).digest('hex')
  const isolated = session.fromPartition(partition)
  isolated.setPermissionCheckHandler(() => false)
  isolated.setPermissionRequestHandler((_web, _permission, respond) =>
    respond(false),
  )
  const win = new BrowserWindow({
    width: 1330,
    height: 890,
    minWidth: 370,
    minHeight: 560,
    title: '刻间工作室 · ' + host,
    show: false,
    webPreferences: {
      session: isolated,
      preload: join(__dirname, 'cloud-inbox.cjs'),
      sandbox: true,
      contextIsolation: true,
      webSecurity: true,
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
      webviewTag: false,
      devTools: false,
    },
  })
  windows.set(host, win)
  win.removeMenu()
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('page-title-updated', (event) => event.preventDefault())
  win.webContents.on('will-attach-webview', (event) => event.preventDefault())
  win.webContents.on('will-navigate', (event, url) => {
    if (url !== host + '/') event.preventDefault()
  })
  win.webContents.on('will-redirect', (event) => event.preventDefault())
  win.webContents.on('will-prevent-unload', (event) => {
    const answer = dialog.showMessageBoxSync(win, {
      type: 'warning',
      buttons: ['继续同步', '放弃本页更改并关闭'],
      defaultId: 0,
      cancelId: 0,
      message: '当前有尚未同步的改动。',
    })
    if (answer === 1) event.preventDefault()
  })
  let loaded = false
  win.on('closed', () => {
    windows.delete(host)
    if (loaded && windows.size === 0) lastClosed?.()
  })
  try {
    await win.loadURL(host + '/')
    if (win.isDestroyed() || win.webContents.getURL() !== host + '/')
      throw Error()
    loaded = true
    if (visible) win.show()
    return host
  } catch {
    if (!win.isDestroyed()) win.destroy()
    throw Error('连接失败，请检查网络、服务器地址和 HTTPS 证书。')
  }
}
