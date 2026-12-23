import { z } from 'zod'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { planInput, selectionInput } from '../../src/domain/learningDigest.ts'
import { DigestJobs, migrateDigests, type DigestOptions } from './digestJobs.ts'
import type { Database, Identity } from './data.ts'
import type { ObsidianOptions } from './obsidian.ts'
import type { DigestAI } from './digestSummary.ts'
import { localFiles } from './vaultFiles.ts'
import { socketFiles } from './vaultSocket.ts'

const target = z.strictObject({ id: z.uuid(), revision: z.uuid() })
const runRequest = target.extend({ retry: z.uuid().optional() })
const changes = z.union([
  z.strictObject({ config: planInput }),
  target.extend({ config: planInput }),
])
const runId = z.strictObject({ id: z.uuid() })
const page = z.strictObject({
  limit: z.coerce.number().int().min(1).max(500).optional(),
})

export async function digestApi(
  app: FastifyInstance,
  db: Database,
  signedIn: (req: FastifyRequest) => Promise<Identity | undefined>,
  ai: DigestAI,
  obsidian: ObsidianOptions = {},
  options: DigestOptions = {},
) {
  await migrateDigests(db)
  const files = obsidian.socket
    ? socketFiles(obsidian.socket)
    : localFiles(obsidian)
  const jobs = new DigestJobs(db, files, ai, options)
  const start = () => {
    void jobs
      .tick()
      .catch(() => console.error('Learning digest worker unavailable'))
  }
  let timer: NodeJS.Timeout | undefined
  if (options.scheduled)
    app.addHook('onReady', async () => {
      start()
      timer = setInterval(start, 30000)
      timer.unref()
    })
  app.addHook('onClose', async () => {
    clearInterval(timer)
    await jobs.stop()
  })
  app.register(async (scope) => {
    scope.addHook('preHandler', async (req, res) => {
      const user = await signedIn(req)
      if (!user) return res.code(401).send({})
      if (user.id !== 1) return res.code(403).send({})
    })
    scope.get('/api/digests/today', async () => jobs.latest())
    scope.get('/api/digests', async (req, res) => {
      const query = page.safeParse(req.query)
      if (!query.success) return res.code(422).send({})
      return jobs.list(query.data.limit)
    })
    scope.get('/api/digests/runs/:id', async (req, res) => {
      const p = runId.safeParse(req.params)
      if (!p.success) return res.code(422).send({})
      return (await jobs.detail(p.data.id)) ?? res.code(404).send({})
    })
    scope.post(
      '/api/digests/preview',
      { bodyLimit: 8192 },
      async (req, res) => {
        const parsed = selectionInput.safeParse(req.body)
        if (!parsed.success) return res.code(422).send({})
        return jobs.preview(parsed.data)
      },
    )
    scope.post('/api/digests/plans', { bodyLimit: 8192 }, async (req, res) => {
      const p = changes.safeParse(req.body)
      if (!p.success) return res.code(422).send({})
      const v = p.data
      try {
        const saved =
          'id' in v
            ? await jobs.save(v.config, v.id, v.revision)
            : await jobs.save(v.config)
        if (!saved)
          return res
            .code(409)
            .send({ error: 'id' in v ? 'changed' : 'max_plans' })
        return saved
      } catch (e) {
        if ((e as { code?: string }).code === '23505')
          return res.code(409).send({ error: 'duplicate_name' })
        throw e
      }
    })
    scope.delete('/api/digests/plans', { bodyLimit: 512 }, async (req, res) => {
      const p = target.safeParse(req.body)
      if (!p.success) return res.code(422).send({})
      if (!(await jobs.remove(p.data.id, p.data.revision)))
        return res.code(409).send({ error: 'changed' })
      return { removed: true }
    })
    scope.post('/api/digests/runs', { bodyLimit: 512 }, async (req, res) => {
      const p = runRequest.safeParse(req.body)
      if (!p.success) return res.code(422).send({})
      const id = await jobs.enqueue(
        p.data.id,
        p.data.revision,
        true,
        p.data.retry,
      )
      if (!id) return res.code(409).send({ error: 'already_run' })
      start()
      return res.code(202).send({ id })
    })
    scope.post('/api/digests/archive', { bodyLimit: 512 }, async (req, res) => {
      const p = runId.safeParse(req.body)
      if (!p.success) return res.code(422).send({})
      if (!(await jobs.exportAgain(p.data.id)))
        return res.code(409).send({ error: 'changed' })
      start()
      return res.code(202).send({ id: p.data.id })
    })
  })
}
