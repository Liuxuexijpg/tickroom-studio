import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import type { Database, Identity } from './data.ts'
import { credentials, derive, digest, random, loginLimiter } from './auth.ts'
import { blankWorkspace } from '../../src/domain/seed.ts'
import {
  familySchema,
  changeFamily,
  familyChange,
  type Family,
  type FamilyView,
} from '../../src/domain/family.ts'

const alias = z.string().trim().min(1).max(40)
const code = z.string().regex(/^[a-f0-9]{64}$/)
const register = credentials
  .pick({ name: true, password: true })
  .extend({ alias, code })
  .strict()
const rejoin = z.strictObject({ code, alias })
const today = new Intl.DateTimeFormat('sv-SE', {
  timeZone: process.env.TICKROOM_TIME_ZONE || 'Asia/Shanghai',
})

export async function migrateFamily(db: Database) {
  for (const statement of [
    'CREATE SEQUENCE IF NOT EXISTS family_accounts START 2',
    'CREATE TABLE IF NOT EXISTS family_space (id integer PRIMARY KEY CHECK(id=1), revision integer NOT NULL, body jsonb NOT NULL)',
    'CREATE TABLE IF NOT EXISTS family_invites (id uuid PRIMARY KEY, digest text UNIQUE NOT NULL, expires timestamptz NOT NULL)',
  ])
    await db.query(statement)
}
export function familyApi(
  app: FastifyInstance,
  db: Database,
  session: (req: FastifyRequest) => Promise<Identity | undefined>,
  limit: ReturnType<typeof loginLimiter>,
) {
  const room = async () => {
    const row = (await db.query('SELECT body FROM family_space WHERE id=1'))
      .rows[0] as { body: unknown } | undefined
    return row ? familySchema.parse(row.body) : null
  }
  const view = async (
    account: number,
    space: Family | null,
  ): Promise<FamilyView> => {
    const family = space?.members.some((m) => m.id === account) ? space : null
    const invitations =
      account === 1 && family
        ? ((
            await db.query(
              'SELECT id,expires FROM family_invites WHERE expires>now() ORDER BY expires',
            )
          ).rows as FamilyView['invitations'])
        : []
    return { account, canCreate: account === 1 && !space, family, invitations }
  }
  app.get<{ Querystring: { after?: string } }>(
    '/api/family',
    async (req, res) => {
      const user = await session(req)
      if (!user) return res.code(401).send({})
      const data = await view(user.id, await room())
      // Invitations may expire or be cancelled independently of the shared task revision.
      const stamp = digest(
        JSON.stringify([
          data.account,
          data.canCreate,
          data.family?.revision,
          data.invitations,
        ]),
      )
      if (req.query.after === stamp) return res.code(204).send()
      return { ...data, stamp }
    },
  )
  app.patch('/api/family', { bodyLimit: 12288 }, async (req, res) => {
    const user = await session(req)
    if (!user) return res.code(401).send({})
    const parsed = familyChange.safeParse(req.body)
    if (!parsed.success) return res.code(422).send({})
    const cmd = parsed.data
    if (cmd.kind === 'create') {
      if (user.id !== 1) return res.code(403).send({})
      const family: Family = {
        name: cmd.name,
        revision: 1,
        members: [{ id: user.id, name: cmd.alias }],
        tasks: [],
      }
      const created = await db.query(
        'INSERT INTO family_space(id,revision,body) VALUES(1,1,$1::jsonb) ON CONFLICT DO NOTHING RETURNING revision',
        [JSON.stringify(family)],
      )
      if (!created.rows.length) return res.code(409).send({})
      return view(user.id, family)
    }
    const space = await room()
    if (!space?.members.some((m) => m.id === user.id))
      return res.code(403).send({})
    if (space.revision !== cmd.revision) return res.code(409).send({})
    const changed = changeFamily(space, user.id, cmd, today.format(new Date()))
    if (!changed) return res.code(403).send({})
    if (!familySchema.safeParse(changed).success) return res.code(422).send({})
    const body = JSON.stringify(changed)
    if (Buffer.byteLength(body) > 3 * 1024 * 1024) return res.code(413).send({})
    const result = await db.query(
      'UPDATE family_space SET body=$1::jsonb, revision=revision+1 WHERE id=1 AND revision=$2 RETURNING revision',
      [body, space.revision],
    )
    if (!result.rows.length) return res.code(409).send({})
    return view(user.id, changed)
  })
  app.post('/api/family/invite', { bodyLimit: 128 }, async (req, res) => {
    const user = await session(req)
    if (!user) return res.code(401).send({})
    if (user.id !== 1 || !(await room())) return res.code(403).send({})
    const token = random()
    await db.query('DELETE FROM family_invites WHERE expires<=now()')
    const issued = await db.query(
      "INSERT INTO family_invites(id,digest,expires) SELECT $1,$2,now()+interval '24 hours' WHERE (SELECT count(*) FROM family_invites)<12 RETURNING id,expires",
      [randomUUID(), digest(token)],
    )
    if (!issued.rows.length) return res.code(429).send({})
    return { code: token, invitation: issued.rows[0] }
  })
  app.post('/api/family/cancel', { bodyLimit: 256 }, async (req, res) => {
    const user = await session(req)
    if (!user) return res.code(401).send({})
    if (user.id !== 1) return res.code(403).send({})
    const result = z.strictObject({ id: z.uuid() }).safeParse(req.body)
    if (!result.success) return res.code(422).send({})
    await db.query('DELETE FROM family_invites WHERE id=$1', [result.data.id])
    return view(user.id, await room())
  })
  // Joining is atomic. A duplicate name, stale room revision, expired code or
  // concurrent claim cannot leave an orphan account or consume a second code.
  app.post('/api/family/join', { bodyLimit: 2048 }, async (req, res) => {
    if (!limit.allow(req.ip)) return res.code(429).send({})
    let success = false
    try {
      const existing = await session(req)
      const signup = existing ? null : register.safeParse(req.body)
      const result = signup || rejoin.safeParse(req.body)
      if (!result.success) return res.code(422).send({})
      const key = digest(result.data.code)
      if (
        !(
          await db.query(
            'SELECT id FROM family_invites WHERE digest=$1 AND expires>now()',
            [key],
          )
        ).rows.length
      )
        return res.code(403).send({})
      const space = await room()
      if (
        !space ||
        space.members.length >= 12 ||
        space.members.some(
          (m) => m.id === existing?.id || m.name === result.data.alias,
        )
      )
        return res.code(409).send({})
      const id =
        existing?.id ||
        Number(
          (
            (await db.query("SELECT nextval('family_accounts') AS id"))
              .rows[0] as Identity
          ).id,
        )
      const next = familySchema.parse({
        ...space,
        revision: space.revision + 1,
        members: [...space.members, { id, name: result.data.alias }],
      })
      const params: unknown[] = [space.revision, key, JSON.stringify(next)]
      let create = ''
      if (signup?.success) {
        const salt = random()
        const hash = await derive(signup.data.password, salt)
        params.push(
          id,
          signup.data.name,
          salt,
          hash,
          JSON.stringify(blankWorkspace()),
        )
        create =
          ', created AS (INSERT INTO accounts(id,name,salt,password_hash) SELECT $4,$5,$6,$7 FROM used RETURNING id), initialized AS (INSERT INTO workspaces(owner,body) SELECT id,$8::jsonb FROM created)'
      }
      try {
        const joined = await db.query(
          'WITH locked AS (SELECT id FROM family_space WHERE id=1 AND revision=$1 FOR UPDATE), used AS (DELETE FROM family_invites WHERE digest=$2 AND expires>now() AND EXISTS(SELECT 1 FROM locked) RETURNING id)' +
            create +
            ' UPDATE family_space SET body=$3::jsonb,revision=revision+1 WHERE id=1 AND revision=$1 AND EXISTS(SELECT 1 FROM used) RETURNING revision',
          params,
        )
        if (!joined.rows.length) return res.code(409).send({})
      } catch (err) {
        if ((err as { code?: string }).code === '23505')
          return res.code(409).send({})
        throw err
      }
      success = true
      return { joined: true }
    } finally {
      limit.release(req.ip, success)
    }
  })
}
