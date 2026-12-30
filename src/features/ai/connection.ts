import { useEffect } from 'react'
import { create } from 'zustand'
import { api, cloud, HttpError, useCloud } from '../../store/cloud'
import { unwrap } from '../../domain/desktop'
import {
  emptyModel,
  modelChange,
  type ModelInfo,
  type ModelChange,
} from '../../domain/aiAccess'
import { chatUrl, defaults, type Connection } from './client'

type Mode = 'auto' | 'local' | 'temporary' | 'disabled'
interface ModelSettings {
  namespace: string
  mode: Mode
  profiles: typeof defaults
  key: string
  localNeedsKey: boolean
  info: ModelInfo
  state: 'loading' | 'ready' | 'error'
}

function initial(namespace: string, owner = false): ModelSettings {
  const base: ModelSettings = {
    namespace,
    mode: 'auto',
    profiles: defaults,
    key: '',
    localNeedsKey: false,
    info: emptyModel(false),
    state: 'loading',
  }
  try {
    const current = localStorage.getItem(namespace)
    const legacy =
      !current && (!cloud || owner)
        ? JSON.parse(localStorage.getItem('tickroom.ai.settings.v1') || 'null')
            ?.state
        : undefined
    const stored = current ? JSON.parse(current) : legacy
    if (!stored) return base
    const { profiles, mode } = stored
    const local = {
      provider: 'local' as const,
      baseUrl: String(profiles.local.baseUrl),
      model: String(profiles.local.model),
    }
    chatUrl(local)
    return {
      ...base,
      mode:
        mode === 'disabled'
          ? 'disabled'
          : mode === 'local' || legacy?.selected === 'local'
            ? 'local'
            : 'auto',
      localNeedsKey: stored.localNeedsKey === true,
      profiles: {
        local,
        deepseek: {
          ...defaults.deepseek,
          model: String(profiles.deepseek?.model || defaults.deepseek.model),
        },
      },
    }
  } catch {
    return base
  }
}
export const useModels = create<ModelSettings>(() => initial(''))
const get = useModels.getState,
  set = useModels.setState
let epoch = 0
const saveDevice = (values: Partial<ModelSettings>) => {
  set(values)
  const { namespace, mode, profiles, localNeedsKey } = get()
  // Never serialize a key, a saved connection token or a chat message.
  try {
    if (namespace)
      localStorage.setItem(
        namespace,
        JSON.stringify({
          mode: mode === 'temporary' ? 'auto' : mode,
          profiles: {
            local: {
              baseUrl: profiles.local.baseUrl,
              model: profiles.local.model,
            },
            deepseek: { model: profiles.deepseek.model },
          },
          localNeedsKey,
        }),
      )
  } catch {
    /* Metadata can still be used until the tab closes. */
  }
}
async function savedInfo(change?: ModelChange): Promise<ModelInfo> {
  if (cloud) return api('ai', change ? 'PATCH' : 'GET', change)
  if (window.tickroom)
    return unwrap(await window.tickroom.modelSettings(change))
  return emptyModel(false)
}
export async function refreshModels() {
  const ticket = ++epoch
  try {
    const info = await savedInfo()
    if (ticket !== epoch) return
    const s = get()
    if (s.state !== 'ready' || JSON.stringify(s.info) !== JSON.stringify(info))
      set({ info, state: 'ready' })
  } catch {
    if (ticket === epoch) set({ state: 'error' })
  }
}
export function useModelSetup() {
  const identity = useCloud((s) => s.identity)
  const account = useCloud((s) => s.account)
  useEffect(() => {
    if (cloud && !identity) return
    const namespace = 'tickroom.ai.settings.v2' + (cloud ? '.' + identity : '')
    if (get().namespace !== namespace) set(initial(namespace, account === 1))
    const sync = () => {
      if (document.visibilityState !== 'hidden') void refreshModels()
    }
    void refreshModels()
    const id = cloud ? window.setInterval(sync, 30000) : undefined
    window.addEventListener('online', sync)
    document.addEventListener('visibilitychange', sync)
    return () => {
      epoch++
      window.clearInterval(id)
      window.removeEventListener('online', sync)
      document.removeEventListener('visibilitychange', sync)
      if (cloud) set(initial(''))
    }
  }, [identity, account])
}
export function enableDirect(profile: Connection, key: string) {
  chatUrl(profile)
  const { provider, model, baseUrl } = profile
  saveDevice({
    profiles: {
      ...get().profiles,
      [provider]: {
        provider,
        model: model.trim(),
        baseUrl:
          provider === 'deepseek' ? defaults.deepseek.baseUrl : baseUrl.trim(),
      },
    },
    key: key.trim(),
    mode: provider === 'local' ? 'local' : 'temporary',
    localNeedsKey: provider === 'local' ? !!key.trim() : get().localNeedsKey,
  })
}
export const disableModel = () => saveDevice({ mode: 'disabled', key: '' })
export const enableSaved = () => saveDevice({ mode: 'auto', key: '' })

export async function configureModel(change: ModelChange) {
  const namespace = get().namespace
  const input = modelChange.safeParse(change)
  if (!input.success)
    throw Error('请核对模型名称和 API Key，不能包含空格或换行。')
  try {
    const info = await savedInfo(input.data)
    if (namespace !== get().namespace) return
    ++epoch
    set({ info, state: 'ready' })
    if (change.kind === 'save') enableSaved()
  } catch (e) {
    void refreshModels()
    if (e instanceof HttpError && e.status === 409)
      throw Error('其他设备已修改连接，已重新读取。请核对后再保存。')
    if (e instanceof HttpError && e.status === 401)
      throw Error('登录已失效，请重新登录。')
    if (!cloud && e instanceof Error) throw e
    throw Error('保存状态未确认，请联网后重新读取连接。')
  }
}

export function useConnection() {
  const { mode, profiles, info, key, localNeedsKey, state } = useModels()
  const config: Connection | undefined =
    mode === 'local'
      ? profiles.local
      : mode === 'temporary'
        ? profiles.deepseek
        : mode === 'auto' && info.revision && info.model
          ? { ...defaults.deepseek, model: info.model, saved: info.revision }
          : undefined
  const ready =
    !!config?.model &&
    (config.saved
      ? state === 'ready'
      : mode === 'local'
        ? !localNeedsKey || !!key
        : !!key)
  const label = config
    ? (config.provider === 'local' ? '兼容接口' : 'DeepSeek') +
      ' · ' +
      config.model
    : 'AI 未配置'
  return {
    config,
    key: config?.saved ? '' : key,
    ready,
    label,
    loading: state === 'loading',
  }
}

export async function savedCloudChat(
  config: Connection,
  instruction: string,
  input: string,
  signal: AbortSignal,
) {
  if (!cloud || config.provider !== 'deepseek' || !config.saved)
    throw Error('请检查个人云连接。')
  try {
    const result = await api<{ content: string }>(
      'ai/chat',
      'POST',
      {
        revision: config.saved,
        jsonOutput: config.jsonOutput,
        simpleSummary: config.simpleSummary,
        model: config.model,
        instruction,
        input,
      },
      signal,
    )
    return result.content
  } catch (e) {
    if (signal.aborted) throw e
    if (e instanceof HttpError) {
      if (e.status === 409) {
        await refreshModels()
        throw Error('已保存的连接有变动，请核对模型后重试。')
      }
      if (e.status === 401) throw Error('请重新登录个人云。')
      if (e.status === 413 || e.status === 422)
        throw Error('请缩短模型输入后再试。')
      if (e.status === 429 || e.reason === 'provider_429')
        throw Error('请求过于频繁，请稍后再试。')
      if (e.reason === 'provider_401' || e.reason === 'provider_403')
        throw Error('DeepSeek 拒绝了请求，请检查或更换密钥。')
      if (e.reason === 'provider_402') throw Error('DeepSeek 账户余额不足。')
      if (e.reason === 'provider_400' || e.reason === 'provider_404')
        throw Error('请检查 DeepSeek 模型名称与输入长度。')
      if (e.status === 504) throw Error('模型响应超时，请稍后重试。')
    }
    throw Error('无法通过个人云连接 DeepSeek，请检查网络或服务状态。')
  }
}
