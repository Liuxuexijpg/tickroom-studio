import test from 'node:test'
import assert from 'node:assert/strict'
import { PGlite } from '@electric-sql/pglite'
import { randomBytes, randomUUID } from 'node:crypto'
import { createApp } from '../src/app.ts'
import { digest } from '../src/auth.ts'

test('DeepSeek 加密保存、跨设备使用、账号隔离、指定接口、撤销与密钥遗失', async (t) => {
  const db = new PGlite()
  const origin = 'https://test.invalid',
    code = randomUUID(),
    master = randomBytes(32).toString('hex')
  const key = randomUUID()
  let count = 0,
    mode = 'ok'
  const send: typeof fetch = async (url, options) => {
    count++
    assert.equal(url, 'https://api.deepseek.com/chat/completions')
    assert.equal(options?.redirect, 'error')
    assert.equal(
      new Headers(options?.headers).get('Authorization'),
      'Bearer ' + key,
    )
    assert.ok(!String(options?.body).includes(key))
    if (mode === 'denied')
      return new Response('private ' + key, { status: 401 })
    return Response.json({
      choices: [{ message: { content: mode === 'echo' ? key : '测试成功' } }],
      request: key,
    })
  }
  const open = (master?: string) =>
    createApp({
      db,
      origin,
      activationHash: digest(code),
      expires: Date.now() + 60000,
      ai: { master, send },
    })
  let app = await open(master)
  t.after(async () => {
    await app.close()
    await db.close()
  })
  const req = async (
    path: string,
    cookie = '',
    payload?: object,
    method: 'GET' | 'PATCH' | 'POST' = payload
      ? path === 'ai'
        ? 'PATCH'
        : 'POST'
      : 'GET',
  ) => {
    const response = await app.inject({
      method,
      url: '/api/' + path,
      headers: {
        host: 'test.invalid',
        origin,
        'x-tickroom': '1',
        cookie,
        ...(payload ? { 'content-type': 'application/json' } : {}),
      },
      payload,
    })
    assert.equal(response.body.includes(key), false)
    return response
  }
  const login = async (input: object) => {
    const resp = await req('login', '', input)
    assert.equal(resp.statusCode, 200)
    return String(resp.headers['set-cookie']).split(';')[0]
  }
  const owner = { name: 'primary', password: randomUUID() },
    family = { name: 'guest', password: randomUUID() }
  const first = await login({ ...owner, code }),
    second = await login(owner)
  const save = { kind: 'save', expected: null, model: 'deepseek-flash', key }
  assert.equal((await req('ai')).statusCode, 401)
  assert.equal((await req('ai', '', save)).statusCode, 401)
  assert.equal((await req('ai/chat', '', {})).statusCode, 401)
  assert.equal(
    (await req('ai', first, { ...save, url: 'https://untrusted.invalid' }))
      .statusCode,
    422,
  )
  assert.equal(
    (await req('ai', first, { ...save, key: 'a\nb' })).statusCode,
    422,
  )
  const result = await req('ai', first, save)
  assert.equal(result.statusCode, 200)
  assert.equal((await req('ai', second, save)).statusCode, 409)
  const info = result.json()
  assert.ok(info.revision)
  assert.deepEqual(Object.keys(info).sort(), ['available', 'model', 'revision'])
  assert.deepEqual((await req('ai', second)).json(), info)
  const raw = JSON.stringify(
    (await db.query('SELECT * FROM ai_connections')).rows,
  )
  assert.equal(raw.includes(key), false)
  assert.equal(raw.includes(save.model), false)
  assert.ok(!(await req('workspace', second)).body.includes(info.revision))
  await req(
    'family',
    first,
    { kind: 'create', name: '家庭', alias: '甲' },
    'PATCH',
  )
  const invite = (await req('family/invite', first, {})).json()
  await req('family/join', '', { ...family, alias: '乙', code: invite.code })
  const other = await login(family)
  assert.equal((await req('ai', other)).json().revision, null)
  const call = {
    revision: info.revision,
    model: save.model,
    instruction: '请整理',
    input: '示例句子',
  }
  assert.equal((await req('ai/chat', other, call)).statusCode, 409)
  assert.equal(
    (
      await req('ai/chat', first, {
        ...call,
        baseUrl: 'https://untrusted.invalid',
      })
    ).statusCode,
    422,
  )
  assert.equal(
    (await req('ai/chat', first, { ...call, model: 'other' })).statusCode,
    409,
  )
  assert.equal(count, 0)
  assert.deepEqual((await req('ai/chat', second, call)).json(), {
    content: '测试成功',
  })
  assert.equal(count, 1)
  mode = 'echo'
  assert.equal((await req('ai/chat', second, call)).statusCode, 502)
  mode = 'denied'
  assert.equal(
    (await req('ai/chat', second, call)).json().error,
    'provider_401',
  )
  await app.close()
  app = await open()
  assert.equal((await req('ai', second)).json().available, false)
  assert.equal((await req('ai/chat', second, call)).statusCode, 409)
  await app.close()
  app = await open(randomBytes(32).toString('hex'))
  assert.equal((await req('ai', first)).json().locked, true)
  assert.equal((await req('ai/chat', second, call)).statusCode, 409)
  await app.close()
  app = await open(master)
  mode = 'ok'
  assert.equal((await req('ai/chat', second, call)).statusCode, 200)
  const replace = {
    kind: 'save',
    expected: info.revision,
    model: 'deepseek-v4-pro',
  }
  const updates = await Promise.all([
    req('ai', first, replace),
    req('ai', second, replace),
  ])
  assert.deepEqual(updates.map((u) => u.statusCode).sort(), [200, 409])
  assert.equal((await req('ai/chat', second, call)).statusCode, 409)
  const latest = (await req('ai', first)).json()
  const next = { ...call, model: latest.model, revision: latest.revision }
  assert.equal((await req('ai/chat', first, next)).statusCode, 200)
  const forget = { kind: 'forget', expected: latest.revision }
  assert.equal((await req('ai', other, forget)).statusCode, 409)
  assert.equal((await req('ai', first, forget)).statusCode, 200)
  assert.equal((await req('ai/chat', second, next)).statusCode, 409)
  assert.equal((await db.query('SELECT * FROM ai_connections')).rows.length, 0)
})
