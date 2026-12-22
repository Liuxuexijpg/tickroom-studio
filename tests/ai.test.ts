import assert from 'node:assert/strict'
import test from 'node:test'
import { chat, chatUrl, defaults } from '../src/features/ai/client.ts'
import {
  chooseAction,
  projectDraft,
  taskDraft,
} from '../src/features/ai/drafts.ts'

test('兼容接口接受基础地址和完整路由，DeepSeek 始终使用官方路由', () => {
  const url = 'http://127.0.0.1:8000/v1/chat/completions'
  for (const baseUrl of [url, url + '/', 'http://127.0.0.1:8000/v1/'])
    assert.equal(chatUrl({ ...defaults.local, baseUrl }), url)
  assert.equal(
    chatUrl({ ...defaults.deepseek, baseUrl: 'https://example.org' }),
    'https://api.deepseek.com/chat/completions',
  )
  for (const baseUrl of [
    'file:///tmp',
    'https://token@localhost',
    'https://localhost?token=x',
  ])
    assert.throws(() => chatUrl({ ...defaults.local, baseUrl }))
})

test('请求仅发送指定的模型和消息，凭据仅进入 Authorization 请求头', async (t) => {
  const signal = new AbortController().signal
  const fetchMock = t.mock.method(
    globalThis,
    'fetch',
    async (url: string, init: RequestInit) => {
      assert.equal(url, 'https://api.deepseek.com/chat/completions')
      assert.equal(init.signal, signal)
      assert.equal(init.redirect, 'error')
      assert.equal(
        new Headers(init.headers).get('Authorization'),
        'Bearer example-test-key',
      )
      assert.deepEqual(JSON.parse(String(init.body)), {
        model: defaults.deepseek.model,
        stream: false,
        messages: [
          { role: 'system', content: '写工作报告' },
          { role: 'user', content: '本次选中的记录' },
        ],
      })
      return Response.json({ choices: [{ message: { content: '本周报告' } }] })
    },
  )
  assert.equal(
    await chat(
      defaults.deepseek,
      'example-test-key',
      '写工作报告',
      '本次选中的记录',
      signal,
    ),
    '本周报告',
  )
  await assert.rejects(
    chat(defaults.deepseek, '', '测试', '', signal),
    /API Key/,
  )
  assert.equal(fetchMock.mock.callCount(), 1)
})

test('工作归纳使用 DeepSeek JSON 输出，截断或空回复不采纳也不自动重发', async () => {
  let calls = 0
  const ask = (content: string, finish_reason: string) =>
    chat(
      { ...defaults.deepseek, jsonOutput: true },
      'fixture',
      '返回 JSON 对象',
      '[]',
      new AbortController().signal,
      async (_url, init) => {
        const body = JSON.parse(String(init?.body))
        assert.deepEqual(body.response_format, { type: 'json_object' })
        assert.ok(body.max_tokens > 0)
        calls++
        return Response.json({
          choices: [{ finish_reason, message: { content } }],
        })
      },
    )
  const valid = '{"items":[]}'
  assert.equal(await ask(valid, 'stop'), valid)
  await assert.rejects(ask(valid, 'length'), /减少勾选/)
  await assert.rejects(ask('  ', 'stop'), /正文/)
  assert.equal(calls, 3)
})

test('本地接口支持无密钥，报告鉴权错误和无正文响应', async (t) => {
  const config = { ...defaults.local, model: 'local-model' }
  const signal = new AbortController().signal
  const responses = [
    new Response('', { status: 401 }),
    Response.json({ choices: [] }),
  ]
  t.mock.method(
    globalThis,
    'fetch',
    async (_url: string, init: RequestInit) => {
      assert.equal(new Headers(init.headers).has('Authorization'), false)
      return responses.shift()
    },
  )
  await assert.rejects(chat(config, '', '测试', '', signal), /401/)
  await assert.rejects(chat(config, '', '测试', '', signal), /正文/)
})

test('模型返回多字节分片时保留中文，拒绝超大响应并隐藏异常正文', async () => {
  const request = (response: Response) =>
    chat(
      defaults.deepseek,
      'fixture',
      '测试',
      '',
      new AbortController().signal,
      async () => response,
    )
  const bytes = new TextEncoder().encode(
    JSON.stringify({ choices: [{ message: { content: '中文' } }] }),
  )
  const cut = bytes.findIndex((b) => b >= 128) + 1
  const stream = new ReadableStream({
    start(c) {
      c.enqueue(bytes.slice(0, cut))
      c.enqueue(bytes.slice(cut))
      c.close()
    },
  })
  assert.equal(await request(new Response(stream)), '中文')
  await assert.rejects(
    request(new Response(new Uint8Array(4 * 1024 * 1024 + 1))),
    /回复长度/,
  )
  await assert.rejects(
    request(new Response('sensitive invalid content')),
    (e: Error) =>
      !e.message.includes('sensitive') && e.message.includes('正文'),
  )
})

test('草稿支持代码块 JSON 和多阶段计划，拒绝损坏的响应和日期', () => {
  const draft = projectDraft(
    '\x60\x60\x60json\n{"name":"交付","stages":["投标","验收","验收"]}\n\x60\x60\x60',
  )
  assert.deepEqual(draft.stages, ['投标', '验收'])
  assert.equal(draft.due, '')
  assert.throws(() => projectDraft('说明文字'), /草稿/)
  assert.throws(() => taskDraft('{"title":"测试","due":"2026-02-31"}'), /草稿/)
  assert.equal(
    taskDraft('{"title":"验证接口","priority":"high","itemType":"test"}')
      .itemType,
    'test',
  )
})

test('匹配只接受给定候选与受支持时长；不能确定目标时停止', () => {
  const choices = [{ id: 'p1', name: '投标项目' }]
  assert.equal(
    chooseAction('{"id":"p1","minutes":50}', choices, true).minutes,
    50,
  )
  assert.throws(
    () => chooseAction('{"id":"p1","minutes":80}', choices, true),
    /时长/,
  )
  for (const id of ['unknown', null])
    assert.throws(
      () => chooseAction(JSON.stringify({ id }), choices, false),
      /唯一/,
    )
})
