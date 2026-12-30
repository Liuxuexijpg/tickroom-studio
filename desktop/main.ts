import { showShelf } from './shelf.ts'
import { desktopModel } from './savedModel.ts'
import { localFeedback } from './feedback.ts'
import { readToday } from './journal.ts'
import { openCloudWindow, workDestinations, sendWork } from './cloud.ts'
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
import { dirname, join, relative } from 'node:path'
import { pathToFileURL } from 'node:url'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { appId, attachDesktop } from './runtime.ts'
import { blankWorkspace } from '../src/domain/seed.ts'
import type { Desktop, DesktopAction, Result } from '../src/domain/desktop.ts'
import { safeObsidianUrl } from './links.ts'
import { LocalStorage } from './locations.ts'
import { desktopProfile } from './profile.ts'

const origin = 'tickroom://app/'
// The packaged self-test can only use a freshly allocated, empty profile.
const selfTest = process.argv.includes('--tickroom-self-test')
const temporary = selfTest
  ? mkdtempSync(join(tmpdir(), 'tickroom-check-'))
  : undefined
const {
  directory: profile,
  development,
  isolated,
} = desktopProfile({
  appData: app.getPath('appData'),
  packaged: app.isPackaged,
  argv: process.argv,
  testProfile: process.env.TICKROOM_TEST_PROFILE,
  selfTestDirectory: temporary,
})
if (temporary)
  process.once('exit', () => {
    try {
      rmSync(temporary, { recursive: true, force: true, maxRetries: 3 })
    } catch {
      /* Windows can release cache files asynchronously on exit. */
    }
  })
app.setPath('userData', profile)
app.setPath('sessionData', profile)
app.setAppUserModelId(development || isolated ? appId + '.dev' : appId)
app.setName('Tickroom Studio')
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'tickroom',
    privileges: { standard: true, secure: true, supportFetchAPI: true },
  },
])

let runtime: ReturnType<typeof attachDesktop>
let activationRequested = false
let main: BrowserWindow
let storage: LocalStorage
const info = () => ({
  ...storage.info(app.getVersion()),
  profileDirectory: profile,
  development,
})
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
            root + '\n此目录会存放随手记和报告。保存随手记时可以单独关闭同步。',
          ))
        )
          storage.chooseVault(root)
      }
    } else if (command === 'forgetVault') storage.chooseVault('')
    else if (
      command === 'openReportFolder' ||
      command === 'openProfileFolder' ||
      command === 'openDatabaseFolder'
    ) {
      const path =
        command === 'openProfileFolder'
          ? profile
          : command === 'openReportFolder'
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
    if (reload) {
      runtime.companion.invalidate()
      runtime.clearNotifications()
      main.reload()
    }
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
  handle('work:scan', (input: unknown) =>
    readToday(
      isolated ? join(profile, 'agent-fixtures') : app.getPath('home'),
      input,
    ),
  )
  handle('work:destinations', () => workDestinations())
  handle('work:send', (target: string, batch: unknown) =>
    sendWork(target, batch),
  )
  handle('cloud:open', (input: string) => openCloudWindow(input, !isolated))
  handle('files:open', (raw: unknown) => {
    const key = storage.db.file
    return showShelf(main, 'local:' + key, raw, () => storage.db.file === key)
  })
  handle('companion:info', runtime.companion.info)
  handle('companion:widget', runtime.companion.widget)
  handle('companion:usage', runtime.companion.usage)
  handle('companion:assistant', runtime.companion.assistant)
  handle('runtime:info', runtime.state)
  handle('runtime:routine', runtime.setRoutine)
  handle('runtime:local', runtime.useLocal)
  handle('runtime:preference', runtime.setPreference)
  handle('runtime:update', runtime.update)
  handle('runtime:releases', runtime.releases)
  handle('runtime:test', runtime.testNotification)
  const model = desktopModel(profile)
  handle('model:settings', model.settings)
  handle('model:chat', (...args: Parameters<Desktop['chat']>) =>
    chatRequest(...args, model.resolve),
  )
  handle('model:cancel', cancelChat)
  main.webContents.on('did-start-navigation', () => cancelAll())
  main.webContents.on('destroyed', () => cancelAll())
  const feedback = localFeedback(profile, app.getVersion())
  handle('feedback:book', (change: unknown) =>
    change === undefined ? feedback.read() : feedback.write(change),
  )
  handle('snapshot:list', () => storage.db.snapshots())
  handle('snapshot:read', (day: string) => storage.db.snapshot(day))
  handle('storage:info', info)
  handle('storage:action', choose)
  handle('storage:archive', (folder: string, auto: boolean) => {
    storage.setArchive(folder, auto)
    return info()
  })
  handle('report:export', (name: string) => storage.archive(name))
  handle('obsidian:insight', (request: unknown) => storage.insight(request))
  handle('obsidian:preview', (input: unknown) => storage.previewAppend(input))
  handle('obsidian:append', (input: unknown) => storage.append(input))
  handle('obsidian:index', () => storage.indexVault())
  handle('obsidian:open', async (link: string) => {
    await shell.openExternal(safeObsidianUrl(link))
    return true
  })
}

async function start() {
  try {
    storage = new LocalStorage(profile)
  } catch (err) {
    if (selfTest) throw err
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
      !/^\/(?:assets\/[a-z0-9._-]+|hourglass\.svg|capsule\.html|dock\.html|shelf\.html)?$/i.test(
        url.pathname,
      )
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
            "default-src 'self'; script-src 'self'; worker-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; object-src 'none'; form-action 'none'; frame-ancestors 'none'; frame-src 'none'",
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
    icon: join(app.getAppPath(), 'build', 'icon.ico'),
    title: development ? '刻间工作室 · 开发测试' : '刻间工作室',
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      backgroundThrottling: !isolated,
      nodeIntegration: false,
      sandbox: true,
      contextIsolation: true,
      webSecurity: true,
      webviewTag: false,
      devTools: !app.isPackaged,
    },
  })
  main.removeMenu()
  if (development) main.on('page-title-updated', (e) => e.preventDefault())
  main.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  main.webContents.on('will-navigate', (e) => e.preventDefault())
  main.webContents.on('will-redirect', (e) => e.preventDefault())
  runtime = attachDesktop(main, storage, profile, isolated, confirm)
  register()
  if (!isolated && (!runtime.silentStart || activationRequested))
    main.once('ready-to-show', () => void runtime.resume())
  await main.loadURL(origin)
  if (selfTest) {
    const result = await main.webContents.executeJavaScript(`(async()=>{
      const api=window.tickroom
      if(!api || !api.load().ok || !(await api.runtime()).ok) return false
      const d=new Date()
      const day=[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
      const journal=await api.scanWork({day,sources:['codex','workbuddy','dsh']})
      if(!journal.ok||journal.value.clips.length||journal.value.reports.some(r=>r.state!=='missing'))return false
      for(let i=0;i<60;i++){
        if(document.querySelector('.app.studio .space')&&document.querySelector('.desktopStart'))return true
        await new Promise(resolve=>setTimeout(resolve,100))
      }
      return false
    })()`)
    if (!result || !runtime.iconReady || storage.db.load().data !== null)
      return app.exit(12)
    // The packaged bridge must be readable from ASAR and copied into the
    // disposable profile. Do not run a client, sample foreground apps or
    // touch a person's configured assistant during the release check.
    const initial = runtime.companion.info()
    if (
      initial.widget ||
      initial.clients.length ||
      runtime.companion.usage().enabled
    )
      return app.exit(15)
    const connected = await runtime.companion.assistant('codex', true)
    if (
      !existsSync(connected.path) ||
      !connected.clients.includes('codex') ||
      !existsSync(join(profile, 'tickroom-codex.json'))
    )
      return app.exit(16)
    await runtime.companion.assistant('codex', false)
    if (existsSync(join(profile, 'tickroom-codex.json'))) return app.exit(17)
    storage.db.save(0, blankWorkspace())
    if (storage.db.load().revision !== 1) return app.exit(13)
    if (process.argv.includes('--check-release')) {
      const current = await runtime.update('check')
      if (!['available', 'current'].includes(current.update.phase))
        return app.exit(14)
    }
    app.quit()
  }
}
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    if (isolated) return
    activationRequested = true
    void runtime?.resume()
  })
  app.on('window-all-closed', () => app.quit())
  app.on('will-quit', () => {
    runtime?.dispose()
    storage?.db.close()
  })
  if (selfTest) setTimeout(() => app.exit(15), 90000).unref()
  app
    .whenReady()
    .then(start)
    .catch((error) => {
      if (selfTest) {
        console.error('Desktop self-test failed.')
        return app.exit(11)
      }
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
