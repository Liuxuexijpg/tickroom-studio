import { BrowserWindow, app, dialog, ipcMain } from 'electron'
import { join } from 'node:path'
import { LocalShelf, parseShelf, shelfCommand } from './shelf-store.ts'

const url = 'tickroom://app/shelf.html'
const windows = new Map<BrowserWindow, BrowserWindow>()
const books = new Map<
  BrowserWindow,
  { store: LocalShelf; busy: boolean; valid: () => boolean }
>()
let registered = false
function register() {
  if (registered) return
  registered = true
  ipcMain.handle('shelf:local-command', async (e, raw: unknown) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    const state = win && books.get(win)
    if (
      !win ||
      !state ||
      !state.valid() ||
      e.senderFrame !== win.webContents.mainFrame ||
      e.senderFrame.url !== url ||
      e.sender !== win.webContents ||
      state.busy
    )
      return { error: '请等待当前操作完成，或重新打开资料中心。' }
    state.busy = true
    const store = state.store
    try {
      const cmd = shelfCommand.parse(raw)
      switch (cmd.kind) {
        case 'load':
          return { data: await store.load() }
        case 'browse': {
          const picker = await dialog.showOpenDialog(win, {
            title: '选择项目目录，仅在本机查看资料',
            properties: ['openDirectory'],
          })
          if (!state.valid() || picker.canceled || !picker.filePaths[0])
            return {}
          return { data: await store.bind(picker.filePaths[0]) }
        }
        case 'detach':
          return { data: await store.bind('') }
        case 'attach':
          return { data: await store.attach(cmd.key, cmd.target) }
        case 'inventory':
          return { manager: store.inventory() }
        case 'forget': {
          const answer = await dialog.showMessageBox(win, {
            type: 'question',
            title: '解除本机目录',
            message: '解除所选的本机目录？',
            detail: cmd.value + '\n原文件和已存交付副本保留。',
            buttons: ['取消', '解除'],
            cancelId: 0,
            defaultId: 0,
          })
          if (answer.response !== 1 || !state.valid()) return {}
          return {
            data: await store.forget(cmd.key, cmd.value),
            manager: store.inventory(),
          }
        }
        case 'discard':
        case 'unlink': {
          const answer = await dialog.showMessageBox(win, {
            type: 'question',
            title: '移除本机关联',
            message: '移除选中的关联和对应本机副本？',
            detail: '保留项目目录中的原文件及交付记录。',
            buttons: ['取消', '移除'],
            cancelId: 0,
            defaultId: 0,
          })
          if (answer.response !== 1 || !state.valid()) return {}
          const data = await store.remove(cmd.id, cmd.kind === 'discard')
          return cmd.kind === 'discard'
            ? { data, manager: store.inventory() }
            : { data }
        }
        case 'copy':
          return { preview: await store.copy(cmd.id) }
        case 'preview':
          return { preview: await store.preview(cmd.key) }
      }
    } catch (error) {
      return {
        error:
          error instanceof Error && /^[\u4e00-\u9fa5]/.test(error.message)
            ? error.message
            : '无法读取。请检查文件类型、权限和大小。',
      }
    } finally {
      state.busy = false
    }
  })
}
export function closeShelf(parent: BrowserWindow) {
  const prev = windows.get(parent)
  if (prev && !prev.isDestroyed()) prev.destroy()
}
export async function showShelf(
  parent: BrowserWindow,
  key: string,
  raw: unknown,
  valid: () => boolean,
) {
  const p = parseShelf(raw)
  if (!valid() || parent.isDestroyed()) return false
  register()
  closeShelf(parent)
  const win = new BrowserWindow({
    parent,
    width: 1230,
    height: 820,
    minWidth: 880,
    minHeight: 600,
    show: false,
    autoHideMenuBar: true,
    title: '项目资料 · ' + p.name,
    backgroundColor: '#f4f6fb',
    webPreferences: {
      preload: join(__dirname, 'shelf-preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      devTools: !app.isPackaged,
      webSecurity: true,
      webviewTag: false,
    },
  })
  win.removeMenu()
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.webContents.on('will-redirect', (e) => e.preventDefault())
  const destroy = () => {
    if (!win.isDestroyed()) win.destroy()
  }
  const guard = () =>
    !win.isDestroyed() &&
    windows.get(parent) === win &&
    !parent.isDestroyed() &&
    valid()
  parent.webContents.once('did-start-navigation', destroy)
  parent.once('closed', destroy)
  win.once('closed', () => {
    if (!parent.isDestroyed()) {
      parent.webContents.off('did-start-navigation', destroy)
      parent.off('closed', destroy)
    }
    if (windows.get(parent) === win) windows.delete(parent)
    books.delete(win)
  })
  windows.set(parent, win)
  books.set(win, {
    store: new LocalShelf(app.getPath('userData'), key, p),
    busy: false,
    valid: guard,
  })
  try {
    await win.loadURL(url)
    if (!guard()) {
      destroy()
      return false
    }
    win.show()
    return true
  } catch {
    destroy()
    return false
  }
}
