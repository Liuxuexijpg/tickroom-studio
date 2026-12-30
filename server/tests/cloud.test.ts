import test from 'node:test'
import assert from 'node:assert/strict'
import { PGlite } from '@electric-sql/pglite'
import { randomUUID } from 'node:crypto'
import { digest } from '../src/auth.ts'
import { createApp } from '../src/app.ts'
import { changes, merge, applyChanges } from '../../src/domain/cloud.ts'
import { initialWorkspace } from '../../src/domain/seed.ts'

test('工作区逐条合并，不覆盖冲突、重复任务或移除项目', () => {
  const base = initialWorkspace()
  const a = structuredClone(base),
    b = structuredClone(base)
  a.tasks[0].title = 'change A'
  b.tasks[1].title = 'change B'
  a.notes['a'] = 'a'
  b.notes['b'] = 'b'
  const combined = merge(base, a, b)!
  assert.equal(combined.tasks[0].title, 'change A')
  assert.equal(combined.tasks[1].title, 'change B')
  assert.equal(combined.notes['a'], 'a')
  assert.equal(combined.notes['b'], 'b')
  assert.deepEqual(applyChanges(base, changes(base, a)), a)
  b.tasks[0].title = 'other'
  assert.equal(merge(base, a, b), null)
  const removed = structuredClone(base)
  removed.projects.shift()
  assert.equal(merge(base, a, removed), null)
  const repeated = structuredClone(base)
  repeated.tasks[0].repeat = 'weekly'
  const finish = (id: string) => {
    const w = structuredClone(repeated)
    w.tasks[0].title = '完成本周任务'
    w.tasks.push({ ...w.tasks[0], id, title: '下一周' })
    return w
  }
  assert.equal(merge(repeated, finish('next-a'), finish('next-b')), null)
})
test('云端首次设置、认证、跨端保存、恢复、注销和并发保护', async (t) => {
  const db = new PGlite()
  const origin = 'https://test.invalid'
  const code = randomUUID()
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
    method: 'GET' | 'POST' | 'PATCH',
    cookie = '',
    payload?: object,
    source = origin,
    current = true,
  ) =>
    app.inject({
      method,
      url: '/api/' + url,
      headers: {
        host: 'test.invalid',
        origin: source,
        'x-tickroom': '1',
        ...(current ? { 'x-tickroom-format': '4' } : {}),
        cookie,
        ...(method === 'GET' ? {} : { 'content-type': 'application/json' }),
      },
      payload,
    })
  const account = { name: 'testUser', password: randomUUID() }
  const handshake = await request('session', 'GET')
  assert.equal(handshake.json().setup, true)
  assert.equal(handshake.headers['x-tickroom-format'], '4')
  assert.ok(handshake.headers['x-tickroom-version'])
  assert.equal((await request('workspace', 'GET')).statusCode, 401)
  assert.equal((await request('snapshots', 'GET')).statusCode, 401)
  assert.equal((await request('archives', 'GET')).statusCode, 401)
  assert.equal((await request('login', 'POST', '', account)).statusCode, 403)
  assert.equal(
    (
      await request(
        'login',
        'POST',
        '',
        { ...account, code },
        'https://different.invalid',
      )
    ).statusCode,
    403,
  )
  const opaque = await request(
    'login',
    'POST',
    '',
    { ...account, code },
    'null',
  )
  assert.equal(opaque.statusCode, 403)
  assert.equal(opaque.json().error, 'origin')
  const wrongCode = await request('login', 'POST', '', {
    ...account,
    code: randomUUID(),
  })
  assert.equal(wrongCode.statusCode, 403)
  assert.equal(wrongCode.json().error, 'activation')
  const first = await request('login', 'POST', '', { ...account, code })
  assert.equal(first.statusCode, 200)
  const raw = String(first.headers['set-cookie'])
  for (const mark of [
    '__Host-tickroom=',
    'Secure',
    'HttpOnly',
    'SameSite=Strict',
  ])
    assert.ok(raw.includes(mark))
  const one = raw.split(';')[0]
  assert.equal((await request('archives', 'GET', one)).json().state, 'disabled')
  const { identity } = (await request('session', 'GET', one)).json()
  assert.match(identity, /^[a-f0-9-]{36}$/)
  for (const url of ['workspace', 'feedback', 'family', 'snapshots']) {
    const result = await app.inject({
      method: 'GET',
      url: '/api/' + url,
      headers: {
        host: 'test.invalid',
        cookie: one,
        'x-tickroom-account': '1',
        'x-tickroom-identity': randomUUID(),
      },
    })
    assert.equal(result.statusCode, 401)
  }
  assert.equal(
    (await request('login', 'POST', '', { ...account, code })).statusCode,
    401,
  )
  assert.equal(
    (await request('login', 'POST', '', { ...account, password: randomUUID() }))
      .statusCode,
    401,
  )
  const two = String(
    (await request('login', 'POST', '', account)).headers['set-cookie'],
  ).split(';')[0]
  assert.equal((await request('feedback', 'GET')).statusCode, 401)
  const issue = {
    kind: 'create',
    revision: 0,
    area: '任务',
    priority: 'high',
    type: 'problem',
    title: '跟进测试',
    description: '仅反馈',
  }
  assert.equal(
    (await request('feedback', 'PATCH', one, issue, 'https://no.invalid'))
      .statusCode,
    403,
  )
  assert.equal(
    (await request('feedback', 'PATCH', one, { ...issue, notes: {} }))
      .statusCode,
    422,
  )
  const submissions = await Promise.all([
    request('feedback', 'PATCH', one, issue),
    request('feedback', 'PATCH', two, issue),
  ])
  assert.deepEqual(submissions.map((r) => r.statusCode).sort(), [200, 409])
  const reply = await request('feedback', 'PATCH', two, {
    kind: 'comment',
    number: 1,
    revision: 1,
    status: 'verify',
    text: '请复核',
  })
  assert.equal(reply.json().items[0].history.length, 2)
  const edited = await request('feedback', 'PATCH', one, {
    ...issue,
    kind: 'edit',
    number: 1,
    revision: 2,
    title: '修改建议',
  })
  assert.equal(edited.statusCode, 200)
  assert.equal(edited.json().items[0].history.at(-1).status, 'verify')
  assert.equal(
    (
      await request('feedback', 'PATCH', two, {
        ...issue,
        kind: 'edit',
        number: 1,
        revision: 2,
        title: '已过期',
      })
    ).statusCode,
    409,
  )
  const start = (await request('workspace', 'GET', two)).json()
  assert.equal(start.revision, 0)
  assert.ok(!JSON.stringify(start).includes('仅反馈'))
  assert.deepEqual(start.data.tasks, [])
  assert.equal((await request('workspace?after=0', 'GET', one)).statusCode, 204)
  const update = {
    revision: 0,
    operation: randomUUID(),
    patch: [{ type: 'map', field: 'notes', id: 'a', value: 'hello' }],
  }
  assert.equal(
    (
      await request(
        'workspace',
        'PATCH',
        one,
        update,
        'https://different.invalid',
      )
    ).statusCode,
    403,
  )
  assert.equal(
    (await request('workspace', 'PATCH', one, update)).json().revision,
    1,
  )
  assert.equal(
    (await request('workspace', 'PATCH', one, update)).json().revision,
    1,
  )
  assert.equal(
    (
      await request('workspace', 'PATCH', two, {
        ...update,
        operation: randomUUID(),
      })
    ).statusCode,
    409,
  )
  assert.equal(
    (await request('workspace', 'GET', two)).json().data.notes.a,
    'hello',
  )
  assert.equal(
    (
      await request('workspace', 'PATCH', two, {
        revision: 1,
        operation: randomUUID(),
        patch: [
          { type: 'map', field: 'notes', id: '__proto__', value: 'invalid' },
        ],
      })
    ).statusCode,
    422,
  )
  assert.equal(
    (
      await request('workspace', 'PATCH', two, {
        revision: 1,
        operation: randomUUID(),
        restore: initialWorkspace(),
      })
    ).statusCode,
    200,
  )
  const points = (await request('snapshots', 'GET', one)).json()
  assert.equal(points.length, 1)
  assert.equal(points[0].revision, 1)
  const savedPoint = (
    await request('snapshots/' + points[0].day, 'GET', one)
  ).json()
  assert.equal(savedPoint.data.notes.a, 'hello')
  assert.equal(
    (await request('snapshots/2026-02-29', 'GET', one)).statusCode,
    422,
  )
  assert.equal(
    (await request('recovery', 'GET', one)).json().data.notes.a,
    'hello',
  )
  assert.equal(
    (await request('workspace', 'GET', one)).json().data.tasks.length,
    initialWorkspace().tasks.length,
  )
  assert.equal(
    (await request('feedback', 'GET', one)).json().items[0].history.length,
    3,
  )
  const before = (await request('workspace', 'GET', one)).json()
  const payload = (
    revision: number,
    field: string,
    id: string,
    value: object,
  ) => ({
    operation: randomUUID(),
    revision,
    patch: [{ type: 'row', field, id, value }],
  })
  const project = before.data.projects[0]
  const node = {
    id: 'check-v2',
    title: '补充测试',
    due: '2027-01-03',
    deliverable: '用例表',
    result: 'accepted',
    criteria: '全部通过',
    formal: true,
    reviewer: '负责人',
    record: '',
  }
  const rejected = await request(
    'workspace',
    'PATCH',
    one,
    payload(before.revision, 'projects', project.id, {
      ...project,
      milestones: [node],
    }),
  )
  assert.equal(rejected.statusCode, 422)
  assert.equal(rejected.json().error, 'check_delivery')
  const approved = {
    ...node,
    record: '复验单 17',
    rounds: [
      {
        day: '2027-01-03',
        result: node.result,
        record: '复验单 17',
        reviewer: node.reviewer,
        criteria: node.criteria,
      },
    ],
  }
  const accepted = await request(
    'workspace',
    'PATCH',
    one,
    payload(before.revision, 'projects', project.id, {
      ...project,
      milestones: [approved],
    }),
  )
  assert.equal(accepted.statusCode, 200)
  const revision = accepted.json().revision
  const legacy = await request(
    'workspace',
    'PATCH',
    two,
    payload(revision, 'projects', project.id, project),
    origin,
    false,
  )
  assert.equal(legacy.statusCode, 422)
  assert.equal(legacy.json().error, 'upgrade_required')
  const large = await request('workspace', 'PATCH', one, {
    revision,
    operation: randomUUID(),
    patch: [
      {
        type: 'map',
        field: 'notes',
        id: 'large',
        value: 'x'.repeat(8 * 1024 * 1024),
      },
    ],
  })
  assert.equal(large.statusCode, 413)
  assert.equal(
    (await request('workspace', 'GET', two)).json().revision,
    revision,
  )
  const draft = {
    revision,
    operation: randomUUID(),
    patch: [
      {
        type: 'map',
        field: 'reportDrafts',
        id: 'daily',
        value: { title: '工作日报', body: '确认前的内容', at: Date.now() },
      },
    ],
  }
  for (const _ of [1, 2])
    assert.equal(
      (await request('workspace', 'PATCH', one, draft)).json().revision,
      revision + 1,
    )
  const fresh = (await request('workspace', 'GET', two)).json()
  assert.equal(fresh.data.projects[0].milestones[0].record, '复验单 17')
  assert.equal(fresh.data.reportDrafts.daily.body, '确认前的内容')
  assert.equal(fresh.data.notes.large, undefined)
  assert.equal(
    (await request('logout-others', 'POST', one, {})).statusCode,
    200,
  )
  assert.equal((await request('workspace', 'GET', two)).statusCode, 401)
  assert.equal((await request('logout', 'POST', one, {})).statusCode, 200)
  assert.equal((await request('workspace', 'GET', one)).statusCode, 401)
  for (let i = 0; i < 8; i++) await request('login', 'POST', '', {})
  assert.equal((await request('login', 'POST', '', {})).statusCode, 429)
})
