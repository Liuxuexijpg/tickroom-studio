import { extendedWorkspace, format } from '../domain/compatibility'
import { receiveNotes } from './vault'
import type { NoteReceipt } from '../domain/insightArchive'
import { deviceCopy, offlineReady, replaceCopy } from './offline'
import {
  deviceKey,
  sealDevice,
  unsealDevice,
  type LocalKey,
} from '../domain/offline'
import {
  differenceSummary,
  taskConflicts,
  type TaskCollision,
} from '../domain/conflicts'
import { create } from 'zustand'
import { changes, merge, same, type Snapshot } from '../domain/cloud'
import type { Workspace } from '../domain/model'
import { workspaceSchema } from '../domain/backup'

export const cloud =
  !!document.querySelector('meta[name="tickroom-mode"][content="cloud"]') &&
  !window.tickroom
type Phase =
  | 'loading'
  | 'login'
  | 'locked'
  | 'ready'
  | 'saving'
  | 'network'
  | 'conflict'
  | 'failed'
  | 'expired'
interface State {
  identity?: string
  device: 'none' | 'locked' | 'saving' | 'saved' | 'error'
  deviceProblem: string
  collisions?: TaskCollision[]
  account?: number
  phase: Phase
  name: string
  setup: boolean
  problem: string
  pending: boolean
  revision: number
  syncedAt?: number
  serviceVersion?: string
  serviceFormat?: string
}
export const useCloud = create<State>(() => ({
  phase: 'loading',
  device: 'none',
  deviceProblem: '',
  name: '',
  setup: false,
  problem: '',
  pending: false,
  revision: 0,
}))
const set = useCloud.setState
const get = useCloud.getState
export class HttpError extends Error {
  status: number
  reason: string
  constructor(status: number, reason = '') {
    super('HTTP ' + status)
    this.status = status
    this.reason = reason
  }
}
export async function api<T>(
  path: string,
  method = 'GET',
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch('/api/' + path, {
    method,
    credentials: 'same-origin',
    mode: 'same-origin',
    // A no-referrer document can turn a same-origin POST's Origin into "null"
    // in WebKit. Send the site root only to our own API, never an invite URL.
    referrer: location.origin + '/',
    referrerPolicy: 'same-origin',
    redirect: 'error',
    cache: 'no-store',
    // A compressed photo-heavy workspace can take over 20 s on a small uplink.
    signal:
      signal ??
      AbortSignal.timeout(
        /^(workspace|snapshots|recovery|family|feedback)/.test(path)
          ? 75000
          : 18000,
      ),
    headers: {
      'X-Tickroom-Format': format,
      ...(body
        ? { 'Content-Type': 'application/json', 'X-Tickroom': '1' }
        : {}),
      ...(get().identity ? { 'X-Tickroom-Identity': get().identity! } : {}),
      ...(get().account ? { 'X-Tickroom-Account': String(get().account) } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (response.ok && /^(session|workspace)/.test(path)) {
    const serviceVersion =
      response.headers.get('X-Tickroom-Version') || 'unknown'
    const serviceFormat = response.headers.get('X-Tickroom-Format') || '1'
    if (
      get().serviceVersion !== serviceVersion ||
      get().serviceFormat !== serviceFormat
    )
      set({ serviceVersion, serviceFormat })
  }
  if (!response.ok) {
    const data = await response.json().catch(() => null)
    throw new HttpError(
      response.status,
      typeof data?.error === 'string' ? data.error : '',
    )
  }
  return response.status === 204 ? (undefined as T) : response.json()
}
export function accessMessage(error: HttpError) {
  if (error.reason === 'origin')
    return '浏览器未能验证本站来源。请用系统浏览器直接打开工作台网址，刷新后重试。'
  return '服务器拒绝了请求，请核对当前网址和账号权限。'
}
function message(error: unknown) {
  if (error instanceof HttpError) {
    if (error.status === 429) return '尝试次数过多，请稍后再试。'
    if (error.reason === 'upgrade_required')
      return '两端版本不匹配。请先导出副本并更新服务和应用。'
    if (error.reason === 'check_delivery')
      return '验收信息发生变化，请核对必过事项、凭证及历史记录。'
    if (error.status === 413)
      return '超出云端工作区容量，请导出副本，再移除不需要的随手记图片或草稿后重试。'
    if (error.status === 422) return '有记录未通过校验，请导出备份以保留更改。'
    if (error.status === 409) return '另一台设备已更新，请先读取最新版本。'
    if (error.status === 401) return '账号或密码不正确，或登录已失效。'
    if (error.status === 403 && error.reason === 'activation')
      return '首次启用码无效或已过期，请核对服务器地址和启用码。'
    if (error.status === 403) return accessMessage(error)
    if (error.status === 400) return '请检查账号和密码的长度与格式。'
  }
  return '暂时无法连接服务器，请检查网络后重试。'
}
interface Binding {
  read: () => Workspace
  write: (w: Workspace) => void
  editing: () => boolean
}
let client: Binding,
  base: Snapshot | undefined,
  pumping: Promise<void> | undefined,
  started = false
let timer = 0,
  version = 0
let request:
  | {
      revision: number
      operation: string
      patch: ReturnType<typeof changes>
      data: Workspace
    }
  | undefined
let otherVersion: Snapshot | undefined
let unlocked: LocalKey | undefined
let deviceStamp: string | undefined
let savingCopy = Promise.resolve(),
  copyVersion = 0
function saveCopy(data: Workspace) {
  if (!unlocked || !base) return
  const secret = unlocked,
    snapshot = base
  const { name, account, identity } = get()
  if (!name || !account || !identity) return
  const ticket = ++copyVersion
  set({ device: 'saving', deviceProblem: '' })
  savingCopy = savingCopy
    .then(async () => {
      if (ticket !== copyVersion || unlocked !== secret) return
      const encrypted = await sealDevice(
        secret,
        { name, account, identity },
        snapshot,
        data,
      )
      if (ticket !== copyVersion || unlocked !== secret) return
      await replaceCopy(deviceStamp, encrypted)
      deviceStamp = encrypted.stamp
      if (ticket === copyVersion) set({ device: 'saved' })
    })
    .catch((e: unknown) => {
      if (ticket === copyVersion)
        set({
          device: 'error',
          deviceProblem:
            e instanceof Error && e.message.includes('另一窗口')
              ? e.message
              : '本机副本保存失败，请检查设备空间，先不要关闭页面。',
        })
    })
}
export async function enableOffline(password: string) {
  if (
    get().device !== 'none' ||
    !base ||
    get().pending ||
    get().phase !== 'ready' ||
    !get().identity
  )
    throw Error('请联网刷新并等待当前账号同步完成。')
  await offlineReady()
  const secret = await deviceKey(password)
  if (
    get().device !== 'none' ||
    !base ||
    get().pending ||
    get().phase !== 'ready' ||
    stopped
  )
    throw Error('工作区有变更，请同步后再试。')
  unlocked = secret
  saveCopy(client.read())
  await savingCopy
  if (get().device === 'error') throw Error(get().deviceProblem)
}
export async function unlockOffline(password: string) {
  const saved = await deviceCopy()
  if (!saved || saved.stamp !== deviceStamp)
    throw Error('离线副本已更改，请刷新后再试。')
  const { data, current, secret } = await unsealDevice(saved, password).catch(
    () => {
      throw Error('离线口令不正确，或本机副本无法读取。未修改原文件。')
    },
  )
  base = data.base
  unlocked = secret
  request = undefined
  client.write(current)
  set({
    name: data.name,
    identity: data.identity,
    account: data.account,
    revision: data.base.revision,
    phase: 'network',
    pending: data.patch.length > 0,
    problem: '正在连接个人云…',
    device: 'saved',
    deviceProblem: '',
  })
  void flush()
}
export async function removeOffline() {
  if (get().pending || get().device === 'saving')
    throw Error('请先同步尚未提交的内容。')
  await savingCopy
  if (get().pending || get().device === 'saving')
    throw Error('工作区有变更，请稍后重试。')
  const stamp = deviceStamp
  const secret = unlocked
  unlocked = undefined
  try {
    if (stamp) await replaceCopy(stamp)
  } catch {
    unlocked = secret
    throw Error('无法移除副本，可能已在别处更新。请重新打开后核对。')
  }
  deviceStamp = undefined
  set({ device: 'none', deviceProblem: '' })
}
function hold(error: unknown) {
  const expired = error instanceof HttpError && error.status === 401
  set({
    phase: expired
      ? 'expired'
      : error instanceof HttpError && [422, 413].includes(error.status)
        ? 'failed'
        : 'network',
    problem: message(error),
  })
}
async function fetchSnapshot(after = -1) {
  const snapshot = await api<Snapshot | undefined>('workspace?after=' + after)
  if (!snapshot) return
  return { ...snapshot, data: workspaceSchema.parse(snapshot.data) }
}
function accept(state: Snapshot) {
  base = state
  request = undefined
  client.write(state.data)
  otherVersion = undefined
  set({
    phase: 'ready',
    pending: false,
    revision: state.revision,
    syncedAt: Date.now(),
    problem: '',
    collisions: undefined,
  })
  saveCopy(state.data)
}
export async function openCloud(checkDevice = false) {
  set({ phase: 'loading', problem: '' })
  if (checkDevice) {
    try {
      const saved = await deviceCopy()
      if (saved) {
        deviceStamp = saved.stamp
        set({ phase: 'locked', device: 'locked' })
        return
      }
    } catch {
      // Private browsing and disabled IndexedDB still support the online workspace.
    }
  }
  try {
    const session = await api<{
      name: string | null
      account: number | null
      identity?: string
      setup: boolean
    }>('session')
    if (!session.name || !session.account) {
      set({ phase: 'login', setup: session.setup, name: '' })
      return
    }
    set({ account: session.account, identity: session.identity })
    const snapshot = await fetchSnapshot()
    if (!snapshot) throw Error()
    set({ name: session.name, setup: false })
    accept(snapshot)
  } catch (err) {
    set({ phase: 'network', problem: message(err), name: '' })
  }
}
export async function login(name: string, password: string, code?: string) {
  try {
    const info = await api<{ name: string }>('login', 'POST', {
      name,
      password,
      code,
    })
    if ((get().pending || unlocked) && base) {
      const session = await api<{ account: number; identity?: string }>(
        'session',
      )
      if (
        info.name !== get().name ||
        session.account !== get().account ||
        session.identity !== get().identity
      )
        throw new HttpError(401)
      set({ phase: 'saving', problem: '' })
      await flush()
    } else await openCloud()
  } catch (err) {
    throw Error(message(err))
  }
}
export async function logout(others = false) {
  if (get().pending || (pumping && get().phase === 'saving'))
    throw Error('请先处理待同步的更改。')
  try {
    if (!others && unlocked) await removeOffline()
    await api(others ? 'logout-others' : 'logout', 'POST', {})
    if (!others) {
      stopped = true
      location.replace('/')
    }
  } catch (err) {
    throw Error(message(err))
  }
}
export async function downloadPrevious() {
  try {
    return workspaceSchema.parse(
      (await api<{ data: Workspace }>('recovery')).data,
    )
  } catch (e) {
    throw Error(
      e instanceof HttpError && e.status === 404
        ? '暂时没有导入前的恢复点。'
        : message(e),
    )
  }
}
let stopped = false
export function connectCloud(binding: Binding) {
  if (started || !cloud) return
  client = binding
  started = true
  void openCloud(true)
  const tick = () => {
    if (document.visibilityState !== 'hidden') void flush()
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && get().pending) void flush()
    else tick()
  })
  window.addEventListener('online', tick)
  window.addEventListener('offline', () => {
    if (base && ['ready', 'saving'].includes(get().phase))
      hold(new Error('offline'))
  })
  window.addEventListener('pageshow', (e) => {
    if (e.persisted && !get().pending) location.reload()
    else tick()
  })
  window.addEventListener('beforeunload', (e) => {
    if (
      get().device === 'saving' ||
      (get().pending && get().device !== 'saved')
    ) {
      e.preventDefault()
      e.returnValue = true
    }
  })
  window.setInterval(tick, 6000)
}
export function queueCloud(data: Workspace) {
  if (!base) throw Error('未连接')
  version++
  saveCopy(data)
  if (get().phase === 'conflict' && otherVersion)
    set({
      collisions: taskConflicts(base.data, data, otherVersion.data)?.collisions,
    })
  if (!['expired', 'conflict'].includes(get().phase))
    set({ pending: true, phase: 'saving', problem: '' })
  else set({ pending: true })
  window.clearTimeout(timer)
  timer = window.setTimeout(() => void flush(), 180)
}
async function sync() {
  if (
    !base ||
    stopped ||
    ['expired', 'conflict', 'loading', 'locked', 'login'].includes(get().phase)
  )
    return
  try {
    if (get().pending) {
      if (!request) {
        const data = client.read(),
          patch = changes(base.data, data)
        if (!patch.length) {
          set({ pending: false, phase: 'ready', problem: '' })
          return
        }
        request = {
          revision: base.revision,
          operation: crypto.randomUUID(),
          patch,
          data,
        }
      }
      const { data, ...body } = request
      if (
        get().serviceFormat &&
        get().serviceFormat !== format &&
        extendedWorkspace(data)
      ) {
        request = undefined
        throw new HttpError(422, 'upgrade_required')
      }
      try {
        const saved = await api<{ revision: number; notes?: NoteReceipt[] }>(
          'workspace',
          'PATCH',
          body,
        )
        receiveNotes(saved.notes, true)
        base = { revision: saved.revision, data }
        request = undefined
        const more = client.read() !== data
        saveCopy(client.read())
        set({
          revision: saved.revision,
          syncedAt: Date.now(),
          phase: more ? 'saving' : 'ready',
          pending: more,
          problem: '',
        })
      } catch (e) {
        // Only definite rejections may discard the pending patch. An unknown
        // response must be retried with the original operation id.
        if (e instanceof HttpError && [413, 422].includes(e.status))
          request = undefined
        if (!(e instanceof HttpError) || e.status !== 409) throw e
        const fresh = await fetchSnapshot()
        if (!fresh) throw Error()
        const combined = merge(base.data, client.read(), fresh.data)
        if (!combined) {
          otherVersion = fresh
          const choice = taskConflicts(base.data, client.read(), fresh.data)
          set({
            phase: 'conflict',
            collisions: choice?.collisions,
            problem: choice
              ? '同一项在其他设备有改动，已暂停提交。'
              : '已暂停提交。云端' +
                differenceSummary(base.data, fresh.data) +
                '，本机' +
                differenceSummary(base.data, client.read()) +
                '。请先保留本机副本，再核对云端内容。',
          })
          return
        }
        if (same(combined, fresh.data)) {
          accept(fresh)
          return
        }
        base = fresh
        request = undefined
        client.write(combined)
        saveCopy(combined)
        set({ revision: base.revision, phase: 'saving', pending: true })
      }
    } else {
      if (client.editing()) return
      const previous = base,
        oldVersion = version
      const next = await fetchSnapshot(previous.revision)
      if (
        base !== previous ||
        oldVersion !== version ||
        client.editing() ||
        stopped
      )
        return
      if (next) accept(next)
      else set({ phase: 'ready', problem: '', syncedAt: Date.now() })
    }
  } catch (error) {
    hold(error)
  }
}
export async function flush() {
  if (pumping) return pumping
  if (get().phase === 'failed') return
  pumping = sync().finally(() => {
    pumping = undefined
    if (get().pending && get().phase === 'saving') {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => void flush(), 80)
    }
  })
  return pumping
}
/** Wait for this particular mutation, including a read already in flight.
 * Never infer a receipt from an optimistic local write or a previous PATCH. */
export async function confirmCloudWrite(
  contains: (data: Workspace) => boolean,
) {
  const { account, identity } = get()
  if (!account || !base) throw Error('当前未连接个人云。')
  for (let attempt = 0; attempt < 5; attempt++) {
    if (get().account !== account || get().identity !== identity)
      throw Error('账号已切换，请核对当前工作区。')
    if (!get().pending && get().phase === 'ready' && contains(base.data)) return
    if (!get().pending || !['saving', 'network'].includes(get().phase)) break
    await flush()
    if (get().phase === 'network') break
  }
  if (
    get().identity === identity &&
    get().account === account &&
    !get().pending &&
    get().phase === 'ready' &&
    contains(base.data)
  )
    return
  const state = get()
  throw Error(
    state.device === 'saved' && state.pending && state.phase === 'network'
      ? '已保存到本机离线副本，尚未同步。'
      : '云端尚未确认。' + (state.problem || '请保留当前页面，稍后重试。'),
  )
}
export async function chooseConflicts(
  mine: Set<string>,
  expected: TaskCollision[],
) {
  if (pumping) await pumping
  if (
    !base ||
    !otherVersion ||
    get().phase !== 'conflict' ||
    get().collisions !== expected
  )
    throw Error('内容已更改，请重新核对。')
  const choice = taskConflicts(base.data, client.read(), otherVersion.data)
  if (!choice || !same(choice.collisions, expected))
    throw Error('内容已更改，请重新核对。')
  const data = choice.resolve(mine)
  base = otherVersion
  otherVersion = undefined
  request = undefined
  client.write(data)
  set({
    phase: 'saving',
    pending: true,
    revision: base.revision,
    problem: '',
    collisions: undefined,
  })
  queueCloud(data)
  await flush()
}
export async function discardAndRefresh() {
  const stamp = version
  const next = await fetchSnapshot()
  if (stamp !== version) throw Error('内容已变更，请重试。')
  if (next) accept(next)
}
export async function restoreCloud(data: Workspace, expected: number) {
  if (pumping) await pumping
  if (!base || get().pending || get().phase !== 'ready')
    throw Error('请先等待同步完成。')
  if (base.revision !== expected)
    throw Error('云端已有新内容，请重新预览备份。')
  if (
    get().serviceFormat &&
    get().serviceFormat !== format &&
    extendedWorkspace(data)
  )
    throw Error('请先升级个人云，再导入此版本的备份。')
  const rev = base.revision,
    stamp = version
  const run = async () => {
    set({ phase: 'saving', pending: true })
    try {
      const result = await api<{ revision: number }>('workspace', 'PATCH', {
        revision: rev,
        operation: crypto.randomUUID(),
        restore: data,
      })
      if (version !== stamp) {
        set({
          phase: 'conflict',
          pending: true,
          problem:
            '导入已完成，但本页又有更改。请先导出本机副本，再读取服务器版本。',
        })
        return
      }
      accept({ revision: result.revision, data })
    } catch (e) {
      set({ pending: version !== stamp })
      if (version !== stamp)
        set({
          phase: 'conflict',
          problem: '无法确认导入结果，请先导出本机副本。',
        })
      else if (e instanceof HttpError && e.status === 401) hold(e)
      else set({ phase: 'network', problem: message(e) })
      throw Error(message(e))
    }
  }
  pumping = run().finally(() => {
    pumping = undefined
  })
  return pumping
}
