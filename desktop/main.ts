import { chatRequest, cancelChat, cancelAll } from './chat.ts'
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  net,
  protocol,
  session,
  shell,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
} from 'electron'
import { dirname, join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { existsSync } from 'node:fs'
import type { DesktopAction, Result } from '../src/domain/desktop.ts'
import { safeObsidianUrl } from './links.ts'
import { LocalStorage } from './locations.ts'

const origin = 'tickroom://app/'
const profile =
  !app.isPackaged && process.env.TICKROOM_TEST_PROFILE
    ? resolve(process.env.TICKROOM_TEST_PROFILE)
    : join(app.getPath('appData'), 'Tickroom Studio')
app.setPath('userData', profile)
app.setAppUserModelId('io.github.liuxuexijpg.tickroom')
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'tickroom',
    privileges: { standard: true, secure: true, supportFetchAPI: true },
  },
])

let main: BrowserWindow
let storage: LocalStorage
const info = () => storage.info(app.getVersion())
function failure(err: unknown): Result<never> {
  const code = (err as NodeJS.ErrnoException)?.code
  const text =
    code === 'ENOENT'
      ? '目录或文件不存在，请检查路径。'
      : code === 'ENOSPC'
        ? '磁盘空间不足。'
        : code === 'EACCES' || code === 'EPERM'
          ? '没有访问权限，请检查目录。'
          : err instanceof Error && err.name === 'Error' && !code
            ? err.message
            : '本次操作失败，请检查数据格式、路径和磁盘空间。'
  return { ok: false, error: text }
}
function validate(event: IpcMainEvent | IpcMainInvokeEvent) {
  const frame = event.senderFrame
  if (
    !frame ||
    event.sender !== main.webContents ||
    frame !== main.webContents.mainFrame ||
    frame.url !== origin
  )
    throw Error('请求来源无效。')
}
let choosing = false
async function confirm(title: string, message: string, detail: string) {
  const result = await dialog.showMessageBox(main, {
    title,
    message,
    detail,
    buttons: ['取消', title],
    defaultId: 0,
    cancelId: 0,
    type: 'question',
    noLink: true,
  })
  return result.response === 1
}
async function choose(command: DesktopAction) {
  if (choosing) throw Error('请先关闭当前目录选择窗口。')
  choosing = true
  try {
    let reload = false
    if (command === 'chooseDatabase' || command === 'defaultDatabase') {
      const folder =
        command === 'defaultDatabase'
          ? dirname(storage.defaultDatabase)
          : (
              await dialog.showOpenDialog(main, {
                title: '选择数据库目录',
                properties: ['openDirectory', 'createDirectory'],
              })
            ).filePaths[0]
      if (!folder) return info()
      const file = storage.target(folder)
      if (!relative(storage.db.file, file)) return info()
      const existing = existsSync(file)
      if (
        await confirm(
          existing ? '切换数据库' : '复制并切换',
          existing ? '打开已有工作区？' : '将工作区复制到新目录？',
          file +
            '\n' +
            (existing
              ? '将显示该数据库中的内容，两个工作区不会合并。'
              : '新数据库将包含当前工作区。') +
            ' 原文件保留。切换会重新载入应用、关闭报告自动归档，并清空未保存的表单。',
        )
      ) {
        storage.changeDatabase(folder, existing)
        reload = true
      }
    } else if (command === 'chooseVault') {
      const selected = await dialog.showOpenDialog(main, {
        title: '选择 Obsidian 仓库根目录',
        properties: ['openDirectory'],
      })
      const root = selected.filePaths[0]
      if (root) {
        if (
          existsSync(join(root, '.obsidian')) ||
          (await confirm(
            '使用此目录',
            '没有发现 .obsidian 配置目录',
            root +
              '\n可以作为普通 Markdown 目录使用，请确认这是希望存放报告的位置。',
          ))
        )
          storage.chooseVault(root)
      }
    } else if (command === 'forgetVault') storage.chooseVault('')
    else if (
      command === 'openReportFolder' ||
      command === 'openDatabaseFolder'
    ) {
      const path =
        command === 'openReportFolder'
          ? storage.reportPath
          : dirname(storage.db.file)
      if (await shell.openPath(path)) throw Error('暂时无法打开此目录。')
    } else if (command === 'restorePrevious') {
      if (
        await confirm(
          '恢复原工作区',
          '恢复上次导入前的本机数据？',
          '当前数据库内容会保留为新的恢复点。外部 Markdown 文件不会改动。',
        )
      ) {
        storage.db.restorePrevious()
        reload = true
      }
    } else throw Error('未识别的操作。')
    if (reload) main.reload()
    return info()
  } finally {
    choosing = false
  }
}

function register() {
  ipcMain.on('workspace:load', (event) => {
    try {
      validate(event)
      event.returnValue = { ok: true, value: storage.db.load() }
    } catch (err) {
      event.returnValue = failure(err)
    }
  })
  ipcMain.on('workspace:save', (event, revision, data, restore) => {
    try {
      validate(event)
      event.returnValue = {
        ok: true,
        value: storage.db.save(revision, data, restore === true),
      }
    } catch (err) {
      event.returnValue = failure(err)
    }
  })
  function handle<T extends unknown[]>(
    name: string,
    fn: (...args: T) => unknown,
  ) {
    ipcMain.handle(name, async (event, ...args) => {
      try {
        validate(event)
        return { ok: true, value: await fn(...(args as T)) }
      } catch (err) {
        return failure(err)
      }
    })
  }
  handle('model:chat', chatRequest)
  handle('model:cancel', cancelChat)
  main.webContents.on('did-start-navigation', () => cancelAll())
  main.webContents.on('destroyed', () => cancelAll())
  handle('storage:info', info)
  handle('storage:action', choose)
  handle('storage:archive', (folder: string, auto: boolean) => {
    storage.setArchive(folder, auto)
    return info()
  })
  handle('report:export', (name: string) => storage.archive(name))
  handle('obsidian:open', async (link: string) => {
    await shell.openExternal(safeObsidianUrl(link))
    return true
  })
}

async function start() {
  try {
    storage = new LocalStorage(profile)
  } catch (err) {
    const message = failure(err)
    const choice = await dialog.showMessageBox({
      type: 'warning',
      title: '数据库无法打开',
      message: message.ok ? '无法读取工作区。' : message.error,
      detail:
        '可连接原磁盘后重试，或选择另一份已有的 tickroom.sqlite。切换会保留原配置备份并关闭报告授权。',
      buttons: ['退出', '选择已有数据库'],
      cancelId: 0,
      defaultId: 0,
    })
    if (choice.response !== 1) return app.quit()
    const file = await dialog.showOpenDialog({
      title: '选择已有的 tickroom.sqlite',
      properties: ['openFile'],
      filters: [{ name: '工作区数据库', extensions: ['sqlite'] }],
    })
    if (!file.filePaths[0]) return app.quit()
    LocalStorage.recoverLocation(profile, file.filePaths[0])
    storage = new LocalStorage(profile)
  }
  const web = join(__dirname, 'web')
  protocol.handle('tickroom', (request) => {
    const url = new URL(request.url)
    if (
      url.host !== 'app' ||
      request.method !== 'GET' ||
      !/^\/(?:assets\/[a-z0-9._-]+|hourglass\.svg)?$/i.test(url.pathname)
    )
      return new Response('Not found', { status: 404 })
    const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1)
    return net.fetch(pathToFileURL(join(web, file)).href)
  })
  const defaults = session.defaultSession
  defaults.setPermissionCheckHandler(() => false)
  defaults.setPermissionRequestHandler((_, permission, callback) =>
    callback(false),
  )
  defaults.webRequest.onHeadersReceived(
    { urls: ['tickroom://app/*'] },
    (details, callback) => {
      callback({
        responseHeaders: {
          ...details.responseHeaders,
          'Content-Security-Policy': [
            "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; object-src 'none'; form-action 'none'; frame-ancestors 'none'; frame-src 'none'",
          ],
        },
      })
    },
  )
  main = new BrowserWindow({
    width: 1460,
    height: 940,
    minWidth: 845,
    minHeight: 620,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#f5f7fb',
    title: '刻间工作室',
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      sandbox: true,
      contextIsolation: true,
      webSecurity: true,
      webviewTag: false,
      devTools: !app.isPackaged,
    },
  })
  main.removeMenu()
  main.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  main.webContents.on('will-navigate', (e) => e.preventDefault())
  main.webContents.on('will-redirect', (e) => e.preventDefault())
  register()
  if (app.isPackaged || !process.env.TICKROOM_TEST_PROFILE)
    main.once('ready-to-show', () => main.show())
  await main.loadURL(origin)
}
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    if (!main || main.isDestroyed()) return
    if (main.isMinimized()) main.restore()
    main.show()
    main.focus()
  })
  app.on('window-all-closed', () => app.quit())
  app.on('will-quit', () => storage?.db.close())
  app
    .whenReady()
    .then(start)
    .catch((error) => {
      const result = failure(error)
      dialog.showErrorBox(
        '刻间工作室无法启动',
        (result.ok ? '' : result.error) +
          '\n位置配置保存在 ' +
          join(profile, 'locations.json') +
          '。请保留原文件。',
      )
      app.quit()
    })
}
