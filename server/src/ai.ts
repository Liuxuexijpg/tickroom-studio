import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  randomUUID,
} from 'node:crypto'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import type { Database, Identity } from './data.ts'
import {
  emptyModel,
  modelChange,
  modelSecret,
  savedRequest,
  type ModelInfo,
  type ModelSecret,
} from '../../src/domain/aiAccess.ts'
import { chat, defaults, ModelHttpError } from '../../src/features/ai/client.ts'

type Stored = { revision: string; sealed: string }
interface Options {
  master?: string
  send?: typeof fetch
}
export async function modelApi(
  app: FastifyInstance,
  db: Database,
  session: (req: FastifyRequest) => Promise<Identity | undefined>,
  { master, send }: Options = {},
) {
  if (master && !/^[0-9a-f]{64}$/i.test(master))
    throw Error('Invalid AI encryption configuration')
  const secret = master ? Buffer.from(master, 'hex') : null
  await db.query(
    'CREATE TABLE IF NOT EXISTS ai_connections (owner integer PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE, revision uuid NOT NULL, sealed text NOT NULL)',
  )
  const current = async (owner: number) =>
    (
      await db.query(
        'SELECT revision,sealed FROM ai_connections WHERE owner=$1',
        [owner],
      )
    ).rows[0] as Stored | undefined

  // Bind each encrypted value to its account and server-generated revision.
  function seal(owner: number, revision: string, data: ModelSecret) {
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', secret!, iv)
    cipher.setAAD(Buffer.from('tickroom:deepseek:v1:' + owner + ':' + revision))
    const body = Buffer.concat([
      cipher.update(JSON.stringify(data), 'utf8'),
      cipher.final(),
    ])
    return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64')
  }
  function read(owner: number, row: Stored) {
    if (!secret) return
    try {
      const bytes = Buffer.from(row.sealed, 'base64')
      const decipher = createDecipheriv(
        'aes-256-gcm',
        secret,
        bytes.subarray(0, 12),
      )
      decipher.setAAD(
        Buffer.from('tickroom:deepseek:v1:' + owner + ':' + row.revision),
      )
      decipher.setAuthTag(bytes.subarray(12, 28))
      const data = Buffer.concat([
        decipher.update(bytes.subarray(28)),
        decipher.final(),
      ])
      return modelSecret.parse(JSON.parse(data.toString('utf8')))
    } catch {
      return
    }
  }
  function info(owner: number, row?: Stored): ModelInfo {
    if (!row) return emptyModel(!!secret)
    const data = read(owner, row)
    return data
      ? { available: true, revision: row.revision, model: data.model }
      : { available: !!secret, revision: row.revision, locked: true }
  }
  app.get('/api/ai', async (req, res) => {
    const user = await session(req)
    if (!user) return res.code(401).send({})
    return info(user.id, await current(user.id))
  })
  app.patch('/api/ai', { bodyLimit: 4096 }, async (req, res) => {
    const user = await session(req)
    if (!user) return res.code(401).send({})
    const parsed = modelChange.safeParse(req.body)
    if (!parsed.success) return res.code(422).send({})
    const input = parsed.data,
      owner = user.id
    if (input.kind === 'forget') {
      const deleted = await db.query(
        'DELETE FROM ai_connections WHERE owner=$1 AND revision=$2 RETURNING owner',
        [owner, input.expected],
      )
      if (!deleted.rows.length) return res.code(409).send({})
      return emptyModel(!!secret)
    }
    if (!secret) return res.code(503).send({ error: 'storage_off' })
    const previous = await current(owner)
    if ((previous?.revision ?? null) !== input.expected)
      return res.code(409).send({})
    const key = input.key || (previous && read(owner, previous)?.key)
    if (!key) return res.code(422).send({ error: 'key_required' })
    const revision = randomUUID()
    const params = [
      owner,
      revision,
      seal(owner, revision, { key, model: input.model }),
    ]
    const result = input.expected
      ? await db.query(
          'UPDATE ai_connections SET revision=$2,sealed=$3 WHERE owner=$1 AND revision=$4 RETURNING owner',
          [...params, input.expected],
        )
      : await db.query(
          'INSERT INTO ai_connections(owner,revision,sealed) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING owner',
          params,
        )
    if (!result.rows.length) return res.code(409).send({})
    return { available: true, revision, model: input.model }
  })

  // The client cannot choose a provider URL, credentials, headers or tools.
  const requests = new Map<
    number,
    { active: number; count: number; until: number }
  >()
  let active = 0
  app.post('/api/ai/chat', { bodyLimit: 2 * 1024 * 1024 }, async (req, res) => {
    const user = await session(req)
    if (!user) return res.code(401).send({})
    const parsed = savedRequest.safeParse(req.body)
    if (!parsed.success) return res.code(422).send({})
    const { revision, model, instruction, input } = parsed.data
    const row = await current(user.id)
    if (row?.revision !== revision)
      return res.code(409).send({ error: 'model_changed' })
    const data = read(user.id, row)
    if (!data || data.model !== model)
      return res.code(409).send({ error: 'model_changed' })
    const now = Date.now()
    for (const [id, item] of requests)
      if (item.until <= now && item.active === 0) requests.delete(id)
    const usage = requests.get(user.id) ?? {
      active: 0,
      count: 0,
      until: now + 60000,
    }
    if (active >= 8 || usage.active >= 2 || usage.count >= 30)
      return res.code(429).send({ error: 'busy' })
    usage.count++
    usage.active++
    active++
    requests.set(user.id, usage)
    const controller = new AbortController()
    const stop = () => controller.abort()
    res.raw.once('close', stop)
    req.raw.socket?.setTimeout?.(130000)
    const timeout = setTimeout(stop, 115000)
    try {
      const content = await chat(
        {
          ...defaults.deepseek,
          model,
          jsonOutput: parsed.data.jsonOutput,
          simpleSummary: parsed.data.simpleSummary,
        },
        data.key,
        instruction,
        input,
        controller.signal,
        send,
      )
      // Never forward provider metadata, HTTP error bodies, or reflected keys.
      if (content.includes(data.key))
        return res.code(502).send({ error: 'provider_reply' })
      return { content }
    } catch (e) {
      if (controller.signal.aborted)
        return res.code(504).send({ error: 'timeout' })
      return res.code(502).send({
        error:
          e instanceof ModelHttpError
            ? 'provider_' + e.status
            : 'provider_reply',
      })
    } finally {
      clearTimeout(timeout)
      res.raw.off('close', stop)
      usage.active--
      active--
    }
  })

  // A timer may use the owner's saved connection. It cannot obtain a key or
  // override the endpoint. Resolve it once again at the point of use so that
  // revocation takes effect even for a job already collecting public data.
  return {
    model: async (owner: number) => info(owner, await current(owner)).model,
    summarize: async (
      owner: number,
      instruction: string,
      input: string,
      signal: AbortSignal,
    ) => {
      const saved = await current(owner)
      const model = saved && read(owner, saved)
      if (!model) return
      if (active >= 8) throw new ModelHttpError(429, '正在处理其他请求')
      active++
      try {
        const text = await chat(
          {
            ...defaults.deepseek,
            model: model.model,
            jsonOutput: true,
            simpleSummary: true,
          },
          model.key,
          instruction,
          input,
          signal,
          send,
        )
        if (text.includes(model.key)) throw Error('Invalid result')
        return text
      } finally {
        active--
      }
    },
  }
}
