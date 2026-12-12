import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { lstat } from 'node:fs/promises'
import { basename } from 'node:path'
import type {
  NsisUpdater,
  UpdateCheckResult,
  UpdateInfo,
} from 'electron-updater'
import type { UpdateStatus, UpdateCommand } from '../src/domain/runtime.ts'

export const repository = { owner: 'Liuxuexijpg', repo: 'tickroom-studio' }
export const releasesUrl =
  'https://github.com/' +
  repository.owner +
  '/' +
  repository.repo +
  '/releases/latest'
type Engine = Pick<
  NsisUpdater,
  | 'autoDownload'
  | 'autoInstallOnAppQuit'
  | 'allowDowngrade'
  | 'allowPrerelease'
  | 'disableWebInstaller'
  | 'on'
  | 'logger'
  | 'checkForUpdates'
  | 'downloadUpdate'
  | 'quitAndInstall'
>
const stable = /^(?:0|[1-9]\d{0,6})\.(?:0|[1-9]\d{0,6})\.(?:0|[1-9]\d{0,6})$/

// A release is a single, versioned, per-user installer from this project's stable GitHub channel.
export function installer(info: UpdateInfo, current: string) {
  const { version, files } = info
  if (!stable.test(version) || !stable.test(current)) return
  const next = version.split('.').map(Number),
    local = current.split('.').map(Number)
  const part = next.findIndex((n, i) => local[i] !== n)
  if (part < 0 || next[part] < local[part]) return
  if (
    !('tag' in info) ||
    info.tag !== 'v' + version ||
    'packages' in info ||
    !Array.isArray(files) ||
    files.length !== 1
  )
    return
  const filename = 'Tickroom-Studio-Setup-' + version + '.exe'
  const file = files[0]
  if (
    !file ||
    file.url !== filename ||
    info.path !== filename ||
    file.isAdminRightsRequired ||
    !Number.isSafeInteger(file.size) ||
    !file.size ||
    file.size < 1 ||
    file.size > 1024 ** 3 ||
    file.sha512 !== info.sha512 ||
    !/^[a-zA-Z0-9+/]{86}==$/.test(file.sha512)
  )
    return
  return { version, filename, sha512: file.sha512, bytes: file.size }
}
type Installer = NonNullable<ReturnType<typeof installer>>
export async function verifyInstaller(path: string, asset: Installer) {
  if (basename(path) !== asset.filename) return false
  const stat = await lstat(path)
  if (!stat.isFile() || stat.size !== asset.bytes) return false
  const hash = createHash('sha512')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('base64') === asset.sha512
}

export class WindowsUpdates {
  private engine?: Engine
  private current: string
  private notify: () => void
  private confirm: (version: string) => Promise<boolean>
  private asset?: Installer
  private file = ''
  private token?: UpdateCheckResult['cancellationToken']
  private state: UpdateStatus
  private confirming = false
  constructor(
    current: string,
    engine: Engine | undefined,
    notify: () => void,
    confirm: (version: string) => Promise<boolean>,
  ) {
    this.current = current
    this.notify = notify
    this.state = { phase: engine ? 'idle' : 'unsupported' }
    this.confirm = confirm
    if (!engine) return
    this.engine = engine
    engine.autoDownload = false
    engine.autoInstallOnAppQuit = false
    engine.allowPrerelease = false
    engine.allowDowngrade = false
    engine.disableWebInstaller = true
    engine.logger = null
    engine.on('download-progress', ({ percent }) => {
      if (this.state.phase !== 'downloading' || !Number.isFinite(percent))
        return
      const value = Math.min(100, Math.max(0, Math.floor(percent)))
      if (value !== this.state.percent)
        this.set({ ...this.state, percent: value })
    })
    engine.on('error', () => {
      // Check and download errors also reject the promise. Install errors may only emit.
      if (this.state.phase === 'installing')
        this.set({
          phase: 'error',
          message: '无法启动安装程序，请重新检查或从发布页下载。',
        })
    })
  }
  get status() {
    return { ...this.state }
  }
  private set(state: UpdateStatus) {
    this.state = state
    this.notify()
  }
  private async check() {
    if (
      !this.engine ||
      !['idle', 'current', 'error'].includes(this.state.phase)
    )
      return
    this.set({ phase: 'checking' })
    this.asset = undefined
    this.file = ''
    this.token = undefined
    try {
      const result = await this.engine.checkForUpdates()
      if (!result) throw Error('不可用')
      if (!result.isUpdateAvailable) {
        this.set({ phase: 'current' })
        return
      }
      const match = installer(result.updateInfo, this.current)
      if (!match) {
        this.set({
          phase: 'error',
          message: '更新清单不符合预期，已停止下载。请核对官方发布页。',
        })
        return
      }
      this.token = result.cancellationToken
      this.asset = match
      this.set({
        phase: 'available',
        version: match.version,
        bytes: match.bytes,
      })
    } catch {
      this.set({
        phase: 'error',
        message: '暂时无法检查更新。请检查网络或在 GitHub 查看发布页。',
      })
    }
  }
  private async download() {
    const asset = this.asset
    if (!this.engine || !asset || this.state.phase !== 'available') return
    this.set({
      phase: 'downloading',
      version: asset.version,
      bytes: asset.bytes,
      percent: 0,
    })
    try {
      const paths = await this.engine.downloadUpdate(this.token)
      if (this.token?.cancelled) throw Error('取消')
      this.set({ phase: 'verifying', version: asset.version })
      if (paths.length !== 1 || !(await verifyInstaller(paths[0], asset)))
        throw Error('文件校验失败')
      this.file = paths[0]
      this.set({ phase: 'ready', version: asset.version })
    } catch {
      if (this.token?.cancelled)
        this.set({ phase: 'idle', message: '已取消下载。' })
      else
        this.set({
          phase: 'error',
          message: '下载或校验失败，未安装任何更新。请重新检查。',
        })
    }
  }
  private async install() {
    const asset = this.asset
    if (
      !this.engine ||
      !asset ||
      !this.file ||
      this.state.phase !== 'ready' ||
      this.confirming
    )
      return
    this.confirming = true
    try {
      if (!(await this.confirm(asset.version))) return
      this.set({ phase: 'verifying', version: asset.version })
      // An update may have been sitting in the cache for hours since the download.
      if (!(await verifyInstaller(this.file, asset))) throw Error('校验失败')
      this.set({ phase: 'installing', version: asset.version })
      this.engine.quitAndInstall(false, true)
    } catch {
      this.set({
        phase: 'error',
        message: '安装前校验或启动失败。请重新检查更新。',
      })
    } finally {
      this.confirming = false
    }
  }
  async request(command: UpdateCommand) {
    switch (command) {
      case 'check':
        return this.check()
      case 'download':
        return this.download()
      case 'cancel':
        if (this.state.phase === 'downloading') this.token?.cancel()
        return
      case 'install':
        return this.install()
      default:
        throw Error('未知的更新操作。')
    }
  }
}
