import {
  app,
  BrowserWindow,
  dialog,
  Menu,
  Notification,
  Tray,
  globalShortcut,
  nativeImage,
  powerMonitor,
  shell,
} from 'electron'
import { join } from 'node:path'
import { NsisUpdater } from 'electron-updater'
import { createCompanion } from './companion.ts'
import { DaySettings, dayNotices } from './routine.ts'
import { openCloudWindow, registerWindowActions, showToday } from './cloud.ts'
import { DevicePreferences } from './preferences.ts'
import { ReminderLog, notificationFor } from './reminders.ts'
import { WindowsUpdates, releasesUrl, repository } from './updates.ts'
import type {
  DayAction,
  RuntimeIntent,
  RuntimeState,
  Preferences,
  UpdateCommand,
} from '../src/domain/runtime.ts'
import type { LocalStorage } from './locations.ts'

const loginOptions = { path: process.execPath, args: ['--from-login'] }
export const appId = 'io.github.liuxuexijpg.tickroom'

export function attachDesktop(
  main: BrowserWindow,
  storage: LocalStorage,
  profile: string,
  isolated: boolean,
  confirm: (title: string, message: string, detail: string) => Promise<boolean>,
) {
  const isWin = process.platform === 'win32'
  const installed = isWin && app.isPackaged
  const startupAvailable = installed && !isolated
  const preferences = new DevicePreferences(profile)
  const days = new DaySettings(profile)
  const log = new ReminderLog(profile)
  const shown = new Set<Notification>()
  const icon = nativeImage.createFromPath(
    join(app.getAppPath(), 'build', 'tray.png'),
  )
  const canNotify = !isolated && Notification.isSupported()
  let tray: Tray | undefined
  let quitting = false
  let hinted = false
  let warning = ''
  let closeWarning = ''
  let startOnLogin =
    startupAvailable && app.getLoginItemSettings(loginOptions).openAtLogin
  let companion: ReturnType<typeof createCompanion>
  const updates = new WindowsUpdates(
    app.getVersion(),
    installed
      ? new NsisUpdater({ provider: 'github', ...repository })
      : undefined,
    publish,
    (version) =>
      main.isVisible() && main.isFocused() && !isolated
        ? confirm(
            '重启并安装',
            '安装刻间工作室 v' + version + '？',
            '请先保存表单并备份重要数据。安装会退出当前程序并重启。更新来自 GitHub，已校验 SHA-512。未签名版本可能触发 Windows 安全提示。',
          )
        : Promise.resolve(false),
  )
  function state(): RuntimeState {
    return {
      version: app.getVersion(),
      packaged: app.isPackaged,
      canNotify,
      tray: !!tray,
      startupAvailable,
      preferences: { ...preferences.value, startOnLogin },
      home: days.home,
      routine: days.plan,
      update: updates.status,
      warning: warning || days.warning || preferences.warning || closeWarning,
    }
  }
  function publish() {
    companion?.invalidate()
    if (!quitting && !main.isDestroyed() && !main.webContents.isDestroyed())
      main.webContents.send('runtime:changed', state())
  }
  function open(intent?: RuntimeIntent) {
    if (quitting || main.isDestroyed()) return
    if (main.isMinimized()) main.restore()
    main.show()
    main.focus()
    if (intent) main.webContents.send('runtime:intent', intent)
  }
  let opening = false
  async function resume(action?: DayAction) {
    if (quitting || main.isDestroyed() || opening) return
    const home = days.home
    if (!home) return open(action ? { kind: action } : undefined)
    opening = true
    try {
      for (;;) {
        try {
          await openCloudWindow(home)
          if (action) showToday(home, action)
          return
        } catch {
          if (quitting || main.isDestroyed()) return
          const choice = await dialog.showMessageBox({
            type: 'warning',
            title: '个人云暂时无法连接',
            message: '未能打开 ' + home,
            detail:
              '请检查网络或服务器。打开本机不会覆盖云端数据，也不会改变启动偏好。',
            buttons: ['重试', '打开本机工作区', '退出'],
            defaultId: 0,
            cancelId: 2,
            noLink: true,
          })
          if (choice.response === 1) return open()
          if (choice.response === 2) return app.quit()
        }
      }
    } finally {
      opening = false
    }
  }
  companion = createCompanion(
    main,
    profile,
    isolated,
    storage,
    days,
    () => preferences.value.hideDetails,
    () => preferences.value.reviewIdle,
    (action) => void resume(action),
    () => open({ kind: 'workCapture', target: days.home }),
  )
  registerWindowActions(days, open, publish, () => {
    if (
      !main.isDestroyed() &&
      !quitting &&
      !main.isVisible() &&
      (!tray || !preferences.value.closeToTray)
    )
      app.quit()
  })
  function send(body: string, intent?: RuntimeIntent) {
    if (!canNotify) return false
    const current = storage.db
    const notification = new Notification({ title: '刻间工作室', body, icon })
    shown.add(notification)
    const release = () => shown.delete(notification)
    notification.once('click', () => {
      release()
      if (intent?.kind === 'studio') void resume('studio')
      else if (intent?.kind === 'workCapture')
        open({ kind: 'workCapture', target: days.home })
      else open(storage.db === current ? intent : undefined)
    })
    notification.once('close', release)
    notification.once('failed', () => {
      release()
      warning = '系统未能显示通知。请检查 Windows 通知权限。'
      publish()
    })
    try {
      notification.show()
      return true
    } catch {
      release()
      return false
    }
  }
  function clearNotifications() {
    for (const entry of shown) entry.close()
    shown.clear()
  }
  function reminders() {
    if (quitting || main.isDestroyed() || isolated) return
    const notices = log.take(storage.db.file, storage.db.reminderData())
    const now = new Date()
    if (preferences.value.notifications) {
      for (const note of log.take(
        'day-plan',
        null,
        now,
        dayNotices(days.plan, now),
      ))
        send(note.title, note.intent)
    }
    // Active windows already show the in-app reminder. Remember it across hide and restart.
    if (preferences.value.notifications && !main.isFocused()) {
      const note = notificationFor(notices, preferences.value.hideDetails)
      if (note && !send(note.body, note.intent)) {
        warning = '系统通知不可用，请检查 Windows 设置。'
        publish()
      }
    }
    try {
      log.flush()
    } catch {
      if (!warning) {
        warning = '无法保存提醒记录，重启后可能重复提醒。'
        publish()
      }
    }
  }
  function setPreference(name: keyof Preferences, value: boolean) {
    if (typeof value !== 'boolean' || typeof name !== 'string')
      throw Error('桌面选项格式无效。')
    if (name === 'startOnLogin') {
      if (!startupAvailable)
        throw Error('请在 Windows 安装版中设置登录后启动。')
      app.setLoginItemSettings({
        ...loginOptions,
        name: appId,
        openAtLogin: value,
      })
      startOnLogin = app.getLoginItemSettings(loginOptions).openAtLogin
      if (value !== startOnLogin)
        throw Error('设置未生效，请检查 Windows 启动应用权限。')
    } else {
      preferences.change(name, value)
      if (name === 'notifications' || name === 'hideDetails') {
        clearNotifications()
        warning = ''
      }
    }
    publish()
    return state()
  }
  function testNotification() {
    if (
      !preferences.value.notifications ||
      !send('测试通知已发出。定时任务和专注结束时可在这里提醒。')
    )
      throw Error('无法发送测试通知，请检查系统权限。')
    return true
  }
  function autoCheck() {
    if (!quitting && startupAvailable && preferences.value.autoCheck)
      void updates.request('check')
  }
  const keys = [
    { accelerator: 'Control+Alt+N', slot: 'ideaKey', action: 'insight' },
    { accelerator: 'Control+Alt+Space', slot: 'planKey', action: 'capture' },
  ] as const
  const held = new Set<string>()
  function bindShortcuts() {
    if (isolated || !isWin) return
    const missing: string[] = []
    for (const { accelerator, slot, action } of keys) {
      if (!days.plan[slot]) {
        if (held.delete(accelerator)) globalShortcut.unregister(accelerator)
        continue
      }
      if (held.has(accelerator)) continue
      try {
        if (globalShortcut.register(accelerator, () => void resume(action))) {
          held.add(accelerator)
          continue
        }
      } catch {
        /* key may be reserved by another app */
      }
      missing.push(accelerator)
    }
    if (missing.length)
      days.warning = '快捷键不可用，可能已被占用。' + missing.join('、')
  }
  bindShortcuts()
  if (!isolated && isWin) {
    try {
      if (icon.isEmpty()) throw Error()
      tray = new Tray(icon)
      tray.setToolTip('刻间工作室')
      tray.setContextMenu(
        Menu.buildFromTemplate([
          { label: '今日快览', click: () => companion.trayDesk() },
          { label: '打开刻间工作室', click: () => void resume() },
          { label: '临时收件箱', click: () => void resume('inbox') },
          { label: '小步学习', click: () => void resume('learn') },
          { label: '今天收工', click: () => void resume('wrapUp') },
          { label: '本机工作区', click: () => open() },
          { label: '显示 / 隐藏悬浮工作台', click: () => companion.toggle() },
          { label: '补记工作', click: () => void resume('extraWork') },
          { label: '助手建议', click: () => void resume('assistantInbox') },
          { label: '随手记', click: () => void resume('insight') },
          { label: '一句话安排', click: () => void resume('capture') },
          {
            label: '整理今日工作',
            click: () => open({ kind: 'workCapture', target: days.home }),
          },
          { label: '总日程', click: () => void resume('agenda') },
          { label: '设置与更新', click: () => open({ kind: 'settings' }) },
          { type: 'separator' },
          { label: '退出刻间工作室', click: () => app.quit() },
        ]),
      )
      tray.on('click', () => companion.trayDesk())
    } catch {
      tray?.destroy()
      tray = undefined
      closeWarning = '未能创建系统托盘，关闭窗口将退出应用。'
    }
  }
  function beforeQuit() {
    quitting = true
  }
  main.webContents.on('will-prevent-unload', (event) => {
    quitting = false
    open()
    // The renderer blocks navigation when a database write failed.
    if (updates.status.phase === 'installing') return
    const choice = dialog.showMessageBoxSync(main, {
      type: 'warning',
      title: '还有更改未写入数据库',
      message: '要放弃未保存的更改并退出吗？',
      detail: '建议先留在工作台，重试保存或在系统设置中导出工作区备份。',
      buttons: ['返回工作台', '放弃更改并退出'],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    })
    if (choice === 1) {
      quitting = true
      event.preventDefault()
    }
  })
  app.on('before-quit', beforeQuit)
  main.on('query-session-end', beforeQuit)
  main.on('close', (e) => {
    if (
      !quitting &&
      tray &&
      preferences.value.closeToTray &&
      updates.status.phase !== 'installing'
    ) {
      e.preventDefault()
      main.hide()
      if (!hinted && preferences.value.notifications) {
        hinted = true
        send('已转入系统托盘，定时提醒继续运行。右键托盘图标可退出。')
      }
    }
  })
  const alarm = setInterval(reminders, 15000)
  const updateTimer = setInterval(autoCheck, 12 * 60 * 60 * 1000)
  const startupTimer = setTimeout(autoCheck, 12000)
  const firstTick = setTimeout(reminders, 3000)
  powerMonitor.on('resume', reminders)
  function dispose() {
    quitting = true
    for (const key of held) globalShortcut.unregister(key)
    held.clear()
    clearInterval(alarm)
    clearInterval(updateTimer)
    clearTimeout(startupTimer)
    clearTimeout(firstTick)
    clearNotifications()
    powerMonitor.off('resume', reminders)
    tray?.destroy()
    companion.dispose()
  }
  return {
    companion,
    state,
    open,
    resume,
    setRoutine(value: unknown) {
      days.setPlan(value)
      bindShortcuts()
      publish()
      return state()
    },
    useLocal() {
      days.setHome()
      publish()
      return state()
    },
    dispose,
    clearNotifications,
    setPreference,
    testNotification,
    async update(command: UpdateCommand) {
      await updates.request(command)
      return state()
    },
    async releases() {
      await shell.openExternal(releasesUrl)
      return true
    },
    get silentStart() {
      return (
        !!tray &&
        process.argv.includes('--from-login') &&
        preferences.value.closeToTray
      )
    },
    get iconReady() {
      return !icon.isEmpty()
    },
  }
}
