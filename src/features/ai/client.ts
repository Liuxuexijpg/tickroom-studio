import { unwrap } from '../../domain/desktop.ts'
export type Provider = 'local' | 'deepseek'
export interface Connection {
  provider: Provider
  baseUrl: string
  model: string
  saved?: string
  /** Request-only mode for structured DeepSeek drafts. */
  jsonOutput?: true
  simpleSummary?: true
}
export const defaults: Record<Provider, Connection> = {
  local: { provider: 'local', baseUrl: 'http://127.0.0.1:1234/v1', model: '' },
  deepseek: {
    provider: 'deepseek',
    baseUrl: 'https://api.deepseek.com',
    model: 'deepseek-flash',
  },
}
export function chatUrl(config: Connection) {
  const url = new URL(
    config.provider === 'deepseek'
      ? defaults.deepseek.baseUrl
      : config.baseUrl.trim(),
  )
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error(
      '请填写 HTTP 或 HTTPS 接口地址，地址中不能包含凭据或查询参数。',
    )
  }
  const path = url.pathname.replace(/\/+$/, '')
  url.pathname = path.endsWith('/chat/completions')
    ? path
    : path + '/chat/completions'
  return url.href
}
export class ModelHttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}
// Bound the decoded response as well as the request. A provider may omit
// Content-Length or compress a very large response into a small transfer.
async function replyText(response: Response) {
  const reader = response.body?.getReader()
  if (!reader) return
  const decoder = new TextDecoder()
  let bytes = 0
  let text = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > 4 * 1024 * 1024) {
        await reader.cancel().catch(() => {})
        throw Error('模型返回内容过长，请缩短输入或限制回复长度。')
      }
      text += decoder.decode(value, { stream: true })
    }
    return text + decoder.decode()
  } finally {
    reader.releaseLock()
  }
}
export async function chat(
  config: Connection,
  key: string,
  instruction: string,
  input: string,
  signal: AbortSignal,
  send: typeof fetch = fetch,
) {
  if (!config.model.trim()) throw new Error('请先在系统设置中填写模型名称。')
  if (
    config.saved &&
    (!globalThis.window?.tickroom || config.provider !== 'deepseek' || key)
  )
    throw new Error('请重新选择保存的 DeepSeek 连接。')
  if (config.provider === 'deepseek' && !key.trim() && !config.saved)
    throw new Error('请先在系统设置中填写 DeepSeek API Key。')
  const url = chatUrl(config)
  const bridge = globalThis.window?.tickroom
  if (bridge) {
    signal.throwIfAborted()
    const id = crypto.randomUUID()
    const cancel = () => {
      void bridge.cancelChat(id)
    }
    signal.addEventListener('abort', cancel, { once: true })
    try {
      const result = await bridge.chat(id, config, key, instruction, input)
      signal.throwIfAborted()
      return unwrap(result)
    } finally {
      signal.removeEventListener('abort', cancel)
    }
  }
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (key.trim()) headers.Authorization = 'Bearer ' + key.trim()
  let response: Response
  try {
    response = await send(url, {
      method: 'POST',
      headers,
      signal,
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      body: JSON.stringify({
        model: config.model.trim(),
        stream: false,
        ...(config.provider === 'deepseek' && config.simpleSummary
          ? { thinking: { type: 'disabled' } }
          : {}),
        ...(config.provider === 'deepseek' && config.jsonOutput
          ? { response_format: { type: 'json_object' }, max_tokens: 8192 }
          : {}),
        messages: [
          { role: 'system', content: instruction },
          { role: 'user', content: input },
        ],
      }),
    })
  } catch (err) {
    if (signal.aborted) throw err
    throw new Error(
      typeof window === 'undefined'
        ? '无法连接模型。请检查服务地址和网络。'
        : '无法连接模型。请检查服务地址、网络及模型服务的跨域（CORS）设置。',
    )
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {})
    const reason: Record<number, string> = {
      400: '请核对模型名称或输入长度',
      401: '请检查 API Key',
      402: '账户余额不足',
      403: '请检查访问权限',
      404: '请核对接口地址及模型名称',
      429: '请求过于频繁，请稍后重试',
    }
    throw new ModelHttpError(
      response.status,
      '模型请求失败（HTTP ' +
        response.status +
        '）。' +
        (reason[response.status] || '请检查模型服务后重试。'),
    )
  }
  const raw = await replyText(response)
  let content: unknown
  let reason: unknown
  try {
    const first = raw ? JSON.parse(raw)?.choices?.[0] : undefined
    content = first?.message?.content
    reason = first?.finish_reason
  } catch {
    // A malformed response can contain private data. Do not echo it.
  }
  if (config.jsonOutput && reason === 'length')
    throw new Error('模型回复超出长度，未生成候选。请减少勾选片段后重试。')
  if (typeof content !== 'string' || !content.trim())
    throw new Error(
      '模型没有返回有效的对话正文，请检查接口是否兼容 Chat Completions。',
    )
  return content.trim()
}
