import { BrowserWindow, session, dialog } from 'electron'
import { createHash } from 'node:crypto'
import { cloudAddress } from '../src/domain/cloudAddress.ts'

// Remote code never gets the local profile, preload or the local workspace IPC bridge.
const windows = new Map<string, BrowserWindow>()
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
