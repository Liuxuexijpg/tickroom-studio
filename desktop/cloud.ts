import { BrowserWindow, session, dialog } from 'electron'
import { join } from 'node:path'
import { workBatch } from '../src/domain/workCapture.ts'
import { dateKey } from '../src/domain/dates.ts'
import { createHash, randomUUID } from 'node:crypto'
import { cloudAddress } from '../src/domain/cloudAddress.ts'

// The isolated cloud window only accepts manually selected work summaries.
// It never receives the local profile or the local workspace IPC bridge.
const windows = new Map<string, BrowserWindow>()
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
          Error('云端未接收。请确认已登录、关闭其他弹窗并刷新云端页面。'),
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
  win.on('closed', () => windows.delete(host))
  try {
    await win.loadURL(host + '/')
    if (win.isDestroyed() || win.webContents.getURL() !== host + '/')
      throw Error()
    if (visible) win.show()
    return host
  } catch {
    if (!win.isDestroyed()) win.destroy()
    throw Error('连接失败，请检查网络、服务器地址和 HTTPS 证书。')
  }
}
