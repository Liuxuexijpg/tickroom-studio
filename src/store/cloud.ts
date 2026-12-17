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
  | 'ready'
  | 'saving'
  | 'network'
  | 'conflict'
  | 'failed'
  | 'expired'
interface State {
  account?: number
  phase: Phase
  name: string
  setup: boolean
  problem: string
  pending: boolean
  revision: number
}
export const useCloud = create<State>(() => ({
  phase: 'loading',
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
  constructor(status: number) {
    super('HTTP ' + status)
    this.status = status
  }
}
export async function api<T>(
  path: string,
  method = 'GET',
  body?: unknown,
): Promise<T> {
  const response = await fetch('/api/' + path, {
    method,
    credentials: 'same-origin',
    mode: 'same-origin',
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(18000),
    headers: {
      ...(body
        ? { 'Content-Type': 'application/json', 'X-Tickroom': '1' }
        : {}),
      ...(get().account ? { 'X-Tickroom-Account': String(get().account) } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (!response.ok) throw new HttpError(response.status)
  return response.status === 204 ? (undefined as T) : response.json()
}
function message(error: unknown) {
  if (error instanceof HttpError) {
    if (error.status === 429) return '尝试次数过多，请稍后再试。'
    if (error.status === 413) return '超出云端工作区容量，请先导出备份。'
    if (error.status === 422) return '有记录未通过校验，请导出备份以保留更改。'
    if (error.status === 409) return '另一台设备已更新，请先读取最新版本。'
    if (error.status === 401) return '账号或密码不正确，或登录已失效。'
    if (error.status === 403) return '启用码无效或已过期，请检查地址和启用码。'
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
  set({ phase: 'ready', pending: false, revision: state.revision, problem: '' })
}
export async function openCloud() {
  set({ phase: 'loading', problem: '' })
  try {
    const session = await api<{
      name: string | null
      account: number | null
      setup: boolean
    }>('session')
    if (!session.name || !session.account) {
      set({ phase: 'login', setup: session.setup, name: '' })
      return
    }
    set({ account: session.account })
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
    if (get().pending && base) {
      if (info.name !== get().name) throw Error()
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
  void openCloud()
  const tick = () => {
    if (document.visibilityState !== 'hidden') void flush()
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && get().pending) void flush()
    else tick()
  })
  window.addEventListener('online', tick)
  window.addEventListener('pageshow', (e) => {
    if (e.persisted && !get().pending) location.reload()
    else tick()
  })
  window.addEventListener('beforeunload', (e) => {
    if (get().pending) {
      e.preventDefault()
      e.returnValue = true
    }
  })
  window.setInterval(tick, 6000)
}
export function queueCloud() {
  if (!base) throw Error('未连接')
  version++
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
    ['expired', 'conflict', 'loading', 'login'].includes(get().phase)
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
      try {
        const saved = await api<{ revision: number }>(
          'workspace',
          'PATCH',
          body,
        )
        base = { revision: saved.revision, data }
        request = undefined
        const more = client.read() !== data
        set({
          revision: saved.revision,
          phase: more ? 'saving' : 'ready',
          pending: more,
          problem: '',
        })
      } catch (e) {
        if (!(e instanceof HttpError) || e.status !== 409) throw e
        const fresh = await fetchSnapshot()
        if (!fresh) throw Error()
        const combined = merge(base.data, client.read(), fresh.data)
        if (!combined) {
          set({
            phase: 'conflict',
            problem: '同一项在其他设备有改动，已暂停提交。',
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
        set({ revision: base.revision, phase: 'saving', pending: true })
      }
    } else {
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
      else set({ phase: 'ready', problem: '' })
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
