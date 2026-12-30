import { obsidianApi, type ObsidianOptions } from './obsidian.ts'
import { modelApi } from './ai.ts'
import { digestApi } from './digests.ts'
import type { DigestOptions } from './digestJobs.ts'
import { z } from 'zod'
import { dailyArchives } from './archives.ts'
import { migrateFamily, familyApi } from './family.ts'
import Fastify, { type FastifyRequest } from 'fastify'
import cookie from '@fastify/cookie'
import { readFileSync, readdirSync } from 'node:fs'
import { join, extname } from 'node:path'
import { migrate, repository, maxBytes, type Database } from './data.ts'
import {
  authenticate,
  credentials,
  cookieName,
  cookieOptions,
  derive,
  digest,
  loginLimiter,
  matches,
  random,
} from './auth.ts'
import { feedbackApi } from './feedback.ts'
import { commitSchema } from '../../src/domain/cloud.ts'

import { format } from '../../src/domain/compatibility.ts'
declare const TICKROOM_RELEASE: string
interface Options {
  obsidian?: ObsidianOptions
  db: Database
  origin: string
  root?: string
  archives?: ReturnType<typeof dailyArchives>
  digests?: DigestOptions
  ai?: { master?: string; send?: typeof fetch }
  activationHash?: string
  expires?: number
}
export async function createApp({
  db,
  obsidian,
  origin,
  archives,
  digests,
  ai,
  root,
  activationHash,
  expires,
}: Options) {
  const base = new URL(origin)
  if (base.protocol !== 'https:' || base.origin !== origin)
    throw Error('Expected an HTTPS origin')
  await migrate(db)
  await migrateFamily(db)
  const data = repository(db)
  const limit = loginLimiter()
  const app = Fastify({
    logger: false,
    bodyLimit: maxBytes + 1024 * 1024,
    requestTimeout: 90000,
    connectionTimeout: 35000,
    trustProxy: '127.0.0.1',
    forceCloseConnections: true,
  })
  await app.register(cookie)
  const sessionId = (req: FastifyRequest) =>
    digest(req.cookies[cookieName] || '')
  app.addHook('onRequest', async (req, reply) => {
    reply
      .header(
        'X-Tickroom-Version',
        typeof TICKROOM_RELEASE === 'string' ? TICKROOM_RELEASE : 'dev',
      )
      .header('X-Tickroom-Format', format)
      .header('Cache-Control', 'private, no-store')
      .header('Referrer-Policy', 'no-referrer')
      .header('X-Content-Type-Options', 'nosniff')
      .header('X-Frame-Options', 'DENY')
      .header('Permissions-Policy', 'geolocation=(), microphone=(), camera=()')
      .header(
        'Content-Security-Policy',
        "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; connect-src 'self' https:; worker-src 'self'",
      )
    if (req.headers.host !== base.host)
      return reply.code(421).send({ error: 'host' })
    if (
      !['GET', 'HEAD'].includes(req.method) &&
      (req.headers.origin !== origin ||
        req.headers['x-tickroom'] !== '1' ||
        req.headers['content-type']?.split(';')[0] !== 'application/json')
    )
      return reply.code(403).send({ error: 'origin' })
  })
  app.setErrorHandler((error: Error & { statusCode?: number }, _req, reply) => {
    const code = error.statusCode || 500
    return reply
      .code(code >= 400 && code < 500 ? code : 500)
      .send({ error: code === 413 ? 'too_large' : 'request_failed' })
  })
  app.setNotFoundHandler((_req, res) =>
    res.code(404).send({ error: 'not_found' }),
  )
  const signedIn = async (req: FastifyRequest) => {
    const account = await data.session(sessionId(req))
    const expected = req.headers['x-tickroom-account']
    const identity = req.headers['x-tickroom-identity']
    if (
      (identity !== undefined && identity !== account?.identity) ||
      (expected !== undefined && expected !== String(account?.id))
    )
      return undefined
    return account
  }
  const syncNotes = obsidianApi(app, signedIn, data, obsidian)
  if (archives) {
    app.addHook('onResponse', async (req, res) => {
      if (
        res.statusCode >= 200 &&
        res.statusCode < 300 &&
        /^\/api\/(login|workspace|feedback|family|recovery|snapshots|archives|digests)(?:[/?]|$)/.test(
          req.url,
        )
      )
        void archives.ensure()
    })
    app.addHook('onClose', async () => {
      await archives.finished()
    })
    if (archives.status().state !== 'disabled' && (await data.owner()))
      void archives.ensure()
  }
  app.get('/api/archives', async (req, res) => {
    const user = await signedIn(req)
    if (!user) return res.code(401).send({})
    if (user.id !== 1) return res.code(403).send({})
    return archives?.status() ?? { state: 'disabled' }
  })
  const model = await modelApi(app, db, signedIn, ai)
  await digestApi(app, db, signedIn, model, obsidian, digests)
  feedbackApi(app, db, signedIn)
  familyApi(app, db, signedIn, limit)
  app.get('/api/session', async (req) => {
    const current = req.cookies[cookieName]
      ? await data.session(sessionId(req))
      : undefined
    return {
      name: current?.name ?? null,
      account: current?.id ?? null,
      ...(current ? { identity: current.identity } : {}),
      setup: !current && !(await data.owner()),
    }
  })
  app.post('/api/login', { bodyLimit: 2048 }, async (req, reply) => {
    if (!limit.allow(req.ip))
      return reply.code(429).send({ error: 'slow_down' })
    let success = false
    try {
      const parsed = credentials.safeParse(req.body)
      if (!parsed.success) return reply.code(400).send({ error: 'invalid' })
      const { name, password, code } = parsed.data
      let account = await data.owner()
      if (!account) {
        if (
          !activationHash ||
          !expires ||
          expires <= Date.now() ||
          !code ||
          !matches(digest(code), activationHash)
        )
          return reply.code(403).send({ error: 'activation' })
        const salt = random()
        const hash = await derive(password, salt)
        const created = await data.activate(name, salt, hash)
        if (!created) return reply.code(409).send({ error: 'initialized' })
        account = { ...created, salt, password_hash: hash }
      } else {
        const candidate =
          account.name === name ? account : await data.byName(name)
        const valid = await authenticate(candidate || account, name, password)
        if (code || !candidate || !valid)
          return reply.code(401).send({ error: 'denied' })
        account = candidate
      }
      const raw = random()
      if (!(await data.login(digest(raw), account)))
        return reply.code(401).send({ error: 'denied' })
      reply.setCookie(cookieName, raw, { ...cookieOptions, maxAge: 14 * 86400 })
      success = true
      return { name: account.name }
    } finally {
      limit.release(req.ip, success)
    }
  })
  app.post('/api/logout', async (req, res) => {
    if (req.headers['x-tickroom-account'] && !(await signedIn(req)))
      return res.code(401).send({})
    await data.logout(sessionId(req))
    res.clearCookie(cookieName, cookieOptions)
    return { ok: true }
  })
  app.post('/api/logout-others', async (req, res) => {
    const session = await signedIn(req)
    if (!session) return res.code(401).send({})
    await data.revokeOthers(session.id, sessionId(req))
    return { ok: true }
  })
  app.get<{ Querystring: { after?: string } }>(
    '/api/workspace',
    async (req, res) => {
      const account = await signedIn(req)
      if (!account) return res.code(401).send({})
      const since = Number(req.query.after)
      const row = await data.load(
        account.id,
        Number.isSafeInteger(since) && since >= 0 ? since : -1,
      )
      if (!row) return res.code(204).send()
      return row
    },
  )
  app.patch('/api/workspace', async (req, res) => {
    const account = await signedIn(req)
    if (!account) return res.code(401).send({})
    const parsed = commitSchema.safeParse(req.body)
    if (!parsed.success) return res.code(422).send({})
    const result = await data.save(
      account.id,
      parsed.data,
      req.headers['x-tickroom-format'] === format,
    )
    const notes = await syncNotes(account.id, result.notes)
    return res
      .code(result.status)
      .send({ revision: result.revision, notes, error: result.error })
  })
  app.get('/api/snapshots', async (req, res) => {
    const session = await signedIn(req)
    if (!session) return res.code(401).send({})
    return data.snapshots(session.id)
  })
  app.get<{ Params: { day: string } }>(
    '/api/snapshots/:day',
    async (req, res) => {
      const session = await signedIn(req)
      if (!session) return res.code(401).send({})
      const day = z.iso.date().safeParse(req.params.day)
      if (!day.success) return res.code(422).send({})
      const snapshot = await data.snapshot(session.id, day.data)
      if (!snapshot) return res.code(404).send({})
      return snapshot
    },
  )
  app.get('/api/recovery', async (req, res) => {
    const account = await signedIn(req)
    if (!account) return res.code(401).send({})
    const old = await data.recovery(account.id)
    if (!old) return res.code(404).send({})
    return old
  })
  if (root) {
    const markup = readFileSync(join(root, 'index.html'), 'utf8').replace(
      '<head>',
      '<head><meta name="tickroom-mode" content="cloud"><link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" href="/apple-touch-icon.png"><meta name="apple-mobile-web-app-capable" content="yes">',
    )
    if (!markup.includes('name="tickroom-mode"'))
      throw Error('Missing cloud marker')
    app.get('/', async (_req, res) =>
      res.type('text/html; charset=utf-8').send(markup),
    )
    app.get('/index.html', async (_req, res) => res.redirect('/'))
    const mime: Record<string, string> = {
      '.js': 'application/javascript',
      '.css': 'text/css',
      '.svg': 'image/svg+xml',
      '.woff2': 'font/woff2',
      '.webmanifest': 'application/manifest+json',
      '.png': 'image/png',
    }
    // Enumerate only shipped public assets. No request path is ever passed to fs.
    const assets: string[] = ['/']
    for (const name of [
      'manifest.webmanifest',
      'hourglass.svg',
      'icon-192.png',
      'icon-512.png',
      'apple-touch-icon.png',
      ...readdirSync(join(root, 'assets')).map((n) => 'assets/' + n),
    ]) {
      const type = mime[extname(name)]
      if (!type || !/^(assets\/)?[a-zA-Z0-9._-]+$/.test(name)) continue
      const file = readFileSync(join(root, name))
      assets.push('/' + name)
      app.get('/' + name, async (_req, res) => {
        if (name.startsWith('assets/'))
          res.header('Cache-Control', 'public, max-age=31536000, immutable')
        return res.type(type).send(file)
      })
    }
    const worker = readFileSync(join(root, 'sw.js'), 'utf8').replace(
      /\/\*SHELL_MANIFEST\*\/\s*null/,
      JSON.stringify({
        assets,
        key: digest(markup + JSON.stringify(assets)).slice(0, 24),
      }),
    )
    app.get('/sw.js', async (_req, res) =>
      res.type('application/javascript').send(worker),
    )
  }
  return app
}
