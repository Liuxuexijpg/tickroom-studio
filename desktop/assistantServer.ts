import { createServer, type Server, type Socket } from 'node:net'
import { randomBytes, randomUUID } from 'node:crypto'
import {
  existsSync,
  readFileSync,
  renameSync,
  unlinkSync,
  copyFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { z } from 'zod'
import {
  assistant,
  parseTool,
  type Assistant,
  type Answer,
  type AssistantCall,
} from '../src/domain/agent.ts'
import { writeLocal } from './preferences.ts'

const config = z.strictObject({
  scope: z.string().regex(/^[a-f0-9]{64}$/),
  clients: z.array(assistant).max(2),
  readers: z.array(assistant).max(2).optional(),
})
const disabled: Answer = {
  ok: false,
  error: '助手未获授权或常用工作区已更换，请在本机设置重新授权。',
}
const frame = z.strictObject({
  client: assistant,
  key: z.string().length(64),
  tool: z.strictObject({ name: z.string(), args: z.unknown() }),
})
export class AssistantServer {
  private profile: string
  private scope: () => string
  private call: (input: AssistantCall) => Promise<Answer>
  private pipe?: Server
  private channel = ''
  private readers = new Set<Assistant>()
  private clients = new Map<Assistant, string>()
  private sockets = new Set<Socket>()
  private active = ''
  private recent: Partial<Record<Assistant, number>> = {}
  private generation = 0
  private running: Promise<void> = Promise.resolve()
  private stopping = false
  private path: string
  warning = ''
  constructor(
    profile: string,
    scope: () => string,
    call: (input: AssistantCall) => Promise<Answer>,
  ) {
    this.profile = profile
    this.path = join(profile, 'tickroom-bridge.cjs')
    this.scope = scope
    this.call = call
  }
  private get file() {
    return join(this.profile, 'assistants.json')
  }
  private ticket(client: Assistant) {
    return join(this.profile, 'tickroom-' + client + '.json')
  }
  get info() {
    return {
      path: this.path,
      clients: this.active === this.scope() ? [...this.clients.keys()] : [],
      readers: [...this.readers],
      detected: assistant.options.filter((client) =>
        existsSync(
          join(process.env.TICKROOM_TEST_PROFILE || homedir(), '.' + client),
        ),
      ),
      recent: { ...this.recent },
      warning: this.warning,
    }
  }
  private stop() {
    this.generation++
    this.clients.clear()
    this.readers.clear()
    this.active = ''
    this.recent = {}
    for (const c of assistant.options) {
      try {
        if (existsSync(this.ticket(c))) unlinkSync(this.ticket(c))
      } catch {
        /* The closed channel and revoked key cannot be used again. */
      }
    }
    this.pipe?.close()
    this.pipe = undefined
    for (const socket of this.sockets) socket.destroy()
    this.sockets.clear()
  }
  dispose() {
    this.stopping = true
    this.stop()
  }
  invalidate() {
    if (this.active && this.scope() !== this.active) {
      this.stop()
      this.warning = '常用工作区已切换，已断开助手。请核对后重新授权。'
      try {
        writeLocal(this.file, { scope: this.scope(), clients: [] })
      } catch {
        /* Stored grants also carry the old workspace scope. */
      }
    }
  }
  async start() {
    try {
      if (!existsSync(this.file)) return
      const saved = config.parse(JSON.parse(readFileSync(this.file, 'utf8')))
      if (saved.scope !== this.scope()) {
        if (saved.clients.length)
          this.warning = '常用工作区已更换，请重新授权助手。'
        return
      }
      await this.queue(() =>
        this.listen(saved.clients, saved.scope, saved.readers),
      )
    } catch {
      this.stop()
      this.warning = '助手连接启动失败，请在本机设置重新开启。'
    }
  }
  private queue(run: () => Promise<void>) {
    const next = this.running.then(run)
    this.running = next.catch(() => {})
    return next
  }
  change(client: Assistant, enable: boolean, readOnly = false) {
    const scope = this.scope()
    return this.queue(async () => {
      this.invalidate()
      if (this.stopping || scope !== this.scope()) throw Error('工作区已更换。')
      const next = new Set(this.clients.keys())
      const readers = new Set(this.readers)
      if (enable && readOnly) readers.add(client)
      else readers.delete(client)
      if (enable) next.add(client)
      else next.delete(client)
      try {
        await this.listen([...next], scope, [...readers])
        writeLocal(this.file, {
          scope,
          clients: [...next],
          readers: [...readers],
        })
      } catch {
        this.stop()
        this.warning =
          '本次连接变更失败，已暂停本次运行的连接。请检查设置目录是否可写。'
        throw Error(this.warning)
      }
    })
  }
  private async listen(
    clients: Assistant[],
    scope: string,
    readers: Assistant[] = [],
  ) {
    this.stop()
    this.warning = ''
    if (!clients.length || this.stopping) return
    if (process.platform !== 'win32') throw Error('仅 Windows 桌面版支持。')
    const tmp = this.path + '.' + randomUUID() + '.tmp'
    try {
      copyFileSync(join(__dirname, 'agent-bridge.cjs'), tmp)
      renameSync(tmp, this.path)
    } finally {
      if (existsSync(tmp)) unlinkSync(tmp)
    }
    this.channel = 'tickroom-' + randomBytes(24).toString('hex')
    const server = createServer((socket) => this.receive(socket))
    this.pipe = server
    server.maxConnections = 8
    const stamp = this.generation
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen('\\\\.\\pipe\\' + this.channel, () => {
        server.off('error', reject)
        resolve()
      })
    })
    server.on('error', () => {
      if (this.pipe === server) {
        this.stop()
        this.warning = '本机连接通道异常，请重新启用。'
      }
    })
    if (stamp !== this.generation || this.scope() !== scope || this.stopping)
      throw Error('工作区已切换。')
    this.active = scope
    this.readers = new Set(readers.filter((c) => clients.includes(c)))
    for (const client of clients) {
      const key = randomBytes(32).toString('hex')
      writeLocal(this.ticket(client), { key, pipe: this.channel })
      this.clients.set(client, key)
    }
  }
  private receive(socket: Socket) {
    this.sockets.add(socket)
    socket.on('close', () => this.sockets.delete(socket))
    socket.on('error', () => socket.destroy())
    socket.setEncoding('utf8')
    socket.setTimeout(8500, () => socket.destroy())
    let text = '',
      handled = false
    socket.on('data', (buf) => {
      if (handled) return
      text += buf
      if (text.length > 30000) return socket.destroy()
      if (!text.includes('\n')) return
      handled = true
      const reply = (answer: Answer) => {
        if (!socket.destroyed) socket.end(JSON.stringify(answer) + '\n')
      }
      try {
        const { key, tool, client } = frame.parse(JSON.parse(text))
        this.invalidate()
        if (!this.active || key !== this.clients.get(client))
          return reply(disabled)
        const scope = this.active
        const request = parseTool(tool.name, tool.args)
        if (this.readers.has(client) && request.name.startsWith('propose_'))
          return reply({
            ok: false,
            error: '此助手仅可查询。如需提交建议，请本人在刻间调整授权。',
          })
        this.recent[client] = Date.now()
        this.call({ client, scope, tool: request })
          .then((response) => {
            reply(
              scope === this.scope() && key === this.clients.get(client)
                ? response
                : disabled,
            )
          })
          .catch(() => reply({ ok: false, error: '当前工作区无法响应。' }))
      } catch {
        reply(disabled)
      }
    })
  }
}
