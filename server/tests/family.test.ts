import test from 'node:test'
import assert from 'node:assert/strict'
import { PGlite } from '@electric-sql/pglite'
import { randomUUID } from 'node:crypto'
import { createApp } from '../src/app.ts'
import { digest } from '../src/auth.ts'

test('家庭仅邀请加入，账号隔离、成员解绑、任务权限、重复完成、多人竞态和重新加入', async (t) => {
  const db = new PGlite()
  const origin = 'https://test.invalid',
    code = randomUUID()
  const app = await createApp({
    db,
    origin,
    activationHash: digest(code),
    expires: Date.now() + 60000,
  })
  t.after(async () => {
    await app.close()
    await db.close()
  })
  const request = (
    url: string,
    cookie = '',
    payload?: object,
    method = payload ? 'POST' : 'GET',
    account?: string,
  ) =>
    app.inject({
      method: method as 'GET' | 'POST' | 'PATCH',
      url: '/api/' + url,
      headers: {
        host: 'test.invalid',
        origin,
        'x-tickroom': '1',
        cookie,
        ...(payload ? { 'content-type': 'application/json' } : {}),
        ...(account ? { 'x-tickroom-account': account } : {}),
      },
      payload,
    })
  const owner = { name: 'owner', password: randomUUID() }
  const login = async (cred: object) => {
    const resp = await request('login', '', cred)
    assert.equal(resp.statusCode, 200)
    return String(resp.headers['set-cookie']).split(';')[0]
  }
  const one = await login({ ...owner, code })
  const room = (cookie: string, payload?: object) =>
    request('family', cookie, payload, payload ? 'PATCH' : 'GET')
  const issue = {
    kind: 'create',
    revision: 0,
    area: '工作',
    type: 'idea',
    priority: 'high',
    title: '仅主账号的意见',
    description: '',
  }
  await request('feedback', one, issue, 'PATCH')
  await request(
    'workspace',
    one,
    {
      operation: randomUUID(),
      revision: 0,
      patch: [{ type: 'map', field: 'notes', id: 'private', value: 'private' }],
    },
    'PATCH',
  )
  assert.equal((await room('')).statusCode, 401)
  assert.equal((await room(one)).json().family, null)
  assert.equal((await request('family/invite', one, {})).statusCode, 403)
  const start = { kind: 'create', name: '家园', alias: '管理员' }
  assert.equal((await room(one, start)).statusCode, 200)
  assert.equal((await room(one, start)).statusCode, 409)
  const initial = (await room(one)).json()
  const poll = () => request('family?after=' + initial.stamp, one)
  assert.equal((await poll()).statusCode, 204)
  const revoked = (await request('family/invite', one, {})).json()
  assert.equal((await poll()).statusCode, 200)
  assert.ok(revoked.code)
  await request('family/cancel', one, { id: revoked.invitation.id })
  assert.equal((await poll()).statusCode, 204)
  const guest = { name: 'member', password: randomUUID() }
  const join = (token: string) =>
    request('family/join', '', { ...guest, code: token, alias: '家人' })
  assert.equal((await join(revoked.code)).statusCode, 403)
  const invite = (await request('family/invite', one, {})).json()
  assert.ok(!JSON.stringify((await room(one)).json()).includes(invite.code))
  assert.equal(
    (
      await request('family/join', '', {
        ...owner,
        alias: '家人',
        code: invite.code,
      })
    ).statusCode,
    409,
  )
  const claimed = await Promise.all([join(invite.code), join(invite.code)])
  assert.equal(claimed.filter((r) => r.statusCode === 200).length, 1)
  assert.equal((await join(invite.code)).statusCode, 403)
  const two = await login(guest)
  assert.equal((await request('archives', two)).statusCode, 403)
  const other = (await room(two)).json()
  assert.equal(other.family.members.length, 2)
  assert.equal(other.invitations.length, 0)
  assert.equal((await request('family/invite', two, {})).statusCode, 403)
  assert.deepEqual((await request('workspace', two)).json().data.notes, {})
  assert.equal(
    (await request('workspace', two, undefined, 'GET', '1')).statusCode,
    401,
  )
  assert.equal((await request('feedback', two)).json().items.length, 0)
  assert.equal((await request('recovery', two)).statusCode, 404)
  const input = {
    title: '换床单',
    due: '2030-01-03',
    detail: '棉质',
    repeat: 'weekly',
    assignee: other.account,
  }
  assert.equal(
    (
      await room(one, {
        kind: 'add',
        input: { ...input, notes: 'private' },
        revision: 2,
      })
    ).statusCode,
    422,
  )
  const after = (await room(one, { kind: 'add', input, revision: 2 })).json()
    .family
  const id = after.tasks[0].id
  assert.equal(
    (await room(two, { kind: 'delete', id, revision: 3 })).statusCode,
    403,
  )
  assert.equal(
    (await room(two, { kind: 'remove', member: 1, revision: 3 })).statusCode,
    403,
  )
  const results = await Promise.all(
    [one, two].map((user) => room(user, { kind: 'complete', id, revision: 3 })),
  )
  assert.deepEqual(results.map((r) => r.statusCode).sort(), [200, 409])
  const done = (await room(two)).json().family
  assert.equal(done.tasks.length, 2)
  assert.equal(done.tasks[1].due, '2030-01-10')
  assert.equal(
    (await room(two, { kind: 'complete', id, revision: 4 })).statusCode,
    403,
  )
  const removed = (
    await room(one, { kind: 'remove', member: other.account, revision: 4 })
  ).json().family
  assert.equal(removed.tasks[1].assignee, null)
  assert.equal((await room(two)).json().family, null)
  assert.equal(
    (await room(two, { kind: 'add', input, revision: 5 })).statusCode,
    403,
  )
  const again = (await request('family/invite', one, {})).json()
  assert.equal(
    (await request('family/join', two, { code: again.code, alias: '家人' }))
      .statusCode,
    200,
  )
  assert.equal((await room(two)).json().family.members.length, 2)
  assert.equal(
    (await request('workspace', one)).json().data.notes.private,
    'private',
  )
})
