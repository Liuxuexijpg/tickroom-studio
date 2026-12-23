import test from 'node:test'
import assert from 'node:assert/strict'
import { PGlite } from '@electric-sql/pglite'
import { randomUUID, randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  mkdtemp,
  rm,
  readFile,
  mkdir,
  writeFile,
  appendFile,
  readdir,
} from 'node:fs/promises'
import {
  defaultDigest,
  digestReport,
  digestMarkdown,
  planInput,
  type DigestPlan,
  type RunDetail,
} from '../../src/domain/learningDigest.ts'
import { createApp } from '../src/app.ts'
import { migrate, repository } from '../src/data.ts'
import { cookieName, digest } from '../src/auth.ts'
import { localFiles } from '../src/vaultFiles.ts'
import { DigestJobs, migrateDigests, clockAt } from '../src/digestJobs.ts'
import { chooseItems, digestFeeds, parseFeed } from '../src/digestFeeds.ts'
import { readEdition } from '../src/digestSummary.ts'

const zone = 'Asia/Shanghai',
  day = '2026-03-02'
const base = Date.parse('2026-03-01T23:59:00Z')
const github = (name: string, info: string) => ({
  full_name: 'org/' + name,
  description: info,
  created_at: '2026-03-01T13:20:30Z',
  stargazers_count: 127,
  language: 'Python',
})
const projects = [
  github('Board', 'Build an offline board'),
  github('Library', 'Retrieval tool for agents'),
]
const data = () => Response.json({ items: projects })
const fakeContent = (count: number) =>
  JSON.stringify({
    lead: '今日可以留意本地数据工具。',
    items: Array.from({ length: count }, (_, i) => ({
      index: i + 1,
      summary: '本地处理资料。',
      reason: '适合作为小项目练习。',
    })),
    practice: { index: 1, text: '列出两个使用场景。' },
  })
const plans = (changes: Partial<DigestPlan> = {}): DigestPlan => ({
  ...defaultDigest(),
  sources: ['github'],
  ...changes,
})

test('日期、订阅字段、星期格式、来源和路径校验', () => {
  assert.deepEqual(clockAt(base, zone), { day, time: '07:59' })
  assert.deepEqual(clockAt(base - 479 * 60000, zone), { day, time: '00:00' })
  for (const x of [
    { time: '24:00' },
    { days: [] },
    { days: [1, 1] },
    { sources: ['private'] },
    { name: '../自有文件' },
    { url: 'https://private.test/' },
    { perFeed: 100 },
    { name: ' . ' },
  ])
    assert.equal(planInput.safeParse({ ...plans(), ...x }).success, false)
  assert.equal(defaultDigest().enabled, false)
})

test('订阅源只传固定公开请求，热度和时间有据可查，镜像需开启，主题优先并按链接去重', async () => {
  const urls: string[] = []
  const read = digestFeeds(zone, async (url, init) => {
    assert.equal(init?.redirect, 'error')
    assert.ok(!new Headers(init?.headers).has('authorization'))
    const u = String(url)
    urls.push(u)
    if (u.startsWith('https://huggingface.co/'))
      return new Response('', { status: 503 })
    if (u.startsWith('https://hf-mirror.com/'))
      return Response.json([
        {
          id: 'lab/model',
          createdAt: day + 'T00:00:00Z',
          pipeline_tag: 'text-generation',
          likes: 330,
          downloads: 2000,
          trendingScore: 82,
        },
        { id: 'lab/old', createdAt: '2026-01-01T10:00:00Z' },
        { id: '../malformed', createdAt: day + 'T00:00:00Z' },
        { id: 'lab/newer', createdAt: '2100-01-01T10:00:00Z' },
      ])
    return data()
  })
  const config = plans({
    topics: ['智能体', 'private-topic'],
    sources: ['github', 'huggingface'],
    perFeed: 1,
  })
  const signal = new AbortController().signal
  const first = await read(config, day, new Set(), signal)
  assert.equal(first.checks[1].result, 'unavailable')
  assert.equal(first.items[0].title, 'org/Library')
  assert.equal(urls.length, 2)
  const second = await read(
    { ...config, mirror: true },
    day,
    new Set([first.items[0].url]),
    signal,
  )
  assert.equal(second.items[0].title, 'org/Board')
  assert.equal(second.items[1].url, 'https://huggingface.co/lab/model')
  assert.match(second.items[1].signal, /热度 82/)
  assert.equal(second.checks[1].mirror, true)
  assert.equal(second.checks[1].found, 1)
  assert.equal(urls.length, 3)
  assert(!urls.join().includes('private-topic'))
  assert.equal(
    chooseItems(
      { items: second.items, source: 'github' },
      config,
      day,
      new Set(second.items.map((i) => i.url)),
    ).check.result,
    'seen',
  )
})
test('Atom 和 RSS 限定原始站点，排除实体、恶意链接，AI 不得增加、遗漏或错配编号', () => {
  const xml =
    '<feed><entry><title>视觉 &amp; 文本</title><id>http://arxiv.org/abs/2603.00001v1</id><summary>描述</summary><published>2026-03-01T16:03:22Z</published><arxiv:primary_category term="cs.CV"/></entry></feed>'
  const entries = parseFeed('arxiv', xml, zone)
  assert.equal(entries[0].url, 'https://arxiv.org/abs/2603.00001v1')
  assert.equal(entries[0].published, day)
  assert.equal(entries[0].title, '视觉 & 文本')
  assert.ok(entries[0].signal.includes('计算机视觉'))
  const getPapers = (topics: string[]) =>
    chooseItems(
      {
        source: 'arxiv',
        items: [
          entries[0],
          {
            ...entries[0],
            title: '同类',
            url: 'https://arxiv.org/abs/2603.00002v1',
          },
          {
            ...entries[0],
            title: '跨方向',
            terms: 'cs.CL',
            url: 'https://arxiv.org/abs/2603.00003v1',
          },
        ],
      },
      plans({ topics }),
      day,
      new Set(),
    ).items.map((r) => r.title)
  assert.deepEqual(getPapers(['constructor', '__proto__']), [
    '视觉 & 文本',
    '跨方向',
  ])
  assert.deepEqual(getPapers(['cs.CV']), ['视觉 & 文本', '同类'])
  assert.equal(
    chooseItems(
      { source: 'arxiv', items: entries },
      plans(),
      day,
      new Set(['https://arxiv.org/abs/2603.00001v2']),
    ).check.result,
    'seen',
  )
  const rss =
    '<rss><channel><item><title><![CDATA[测试]]></title><link>https://openai.com/index/news/</link><description>内容</description><pubDate>Sun, 01 Mar 2026 17:00:00 GMT</pubDate></item></channel></rss>'
  assert.equal(parseFeed('openai', rss, zone)[0].title, '测试')
  assert.throws(() =>
    parseFeed(
      'openai',
      rss.replace('openai.com', 'openai.com.forged.invalid'),
      zone,
    ),
  )
  assert.throws(() => parseFeed('arxiv', '<!DOCTYPE feed>' + xml, zone))
  const text = fakeContent(1)
  assert.equal(readEdition(text, entries).articles[0].url, entries[0].url)
  assert.throws(() => readEdition(text, entries.concat(entries)))
  assert.throws(() =>
    readEdition(
      text.replace('本地处理资料。', 'https://fake.invalid'),
      entries,
    ),
  )
  assert.throws(() =>
    readEdition(text.replace('"index":1', '"index":99'), entries),
  )
  assert.throws(() =>
    readEdition(
      fakeContent(2).replace('"index":2', '"index":1'),
      entries.concat(entries),
    ),
  )
})

test('跨天和重启后按时生成，同日只运行一次，先存云端再补写，已有感悟不会被覆盖', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'tickroom-summary-'))
  const folder = join(root, '刻间', '学习日报')
  let time = base,
    calls = 0
  const db = new PGlite()
  t.after(async () => {
    await db.close()
    await rm(root, { recursive: true, force: true, maxRetries: 4 })
  })
  await migrate(db)
  await repository(db).activate('owner', 'unused', 'unused')
  await migrateDigests(db)
  const files = localFiles({ root, digestDirectory: folder })
  const ai = {
    model: async () => 'deepseek-flash',
    summarize: async () => {
      calls++
      return fakeContent(2)
    },
  }
  const create = () =>
    new DigestJobs(db, files, ai, {
      zone,
      now: () => time,
      send: async () => data(),
    })
  const first = create()
  const plan = (await first.save(plans({ enabled: true, days: [1, 3] })))!
  assert.equal((await first.list()).plans[0].next, day + ' 08:00')
  await first.tick()
  assert.equal(calls, 0)
  await first.stop()
  time += 60000
  const a = create(),
    b = create()
  await Promise.all([a.tick(), b.tick(), a.tick()])
  assert.equal(calls, 1)
  const snapshot = await a.list()
  assert.equal(snapshot.runs.length, 1)
  assert.equal(snapshot.plans[0].next, '2026-03-04 08:00')
  const current = await a.detail(snapshot.runs[0].id)
  assert.equal(current?.state, 'complete')
  assert.equal(current?.archive, 'unavailable')
  const report = current!.report!
  assert.equal(report.mode, 'ai')
  assert.ok(digestMarkdown(report).includes('## 我的思考'))
  assert.throws(() => digestReport.parse({ ...report, name: '../other' }))
  await mkdir(folder, { recursive: true })
  time += 10 * 60000
  await a.tick()
  const saved = await a.detail(current!.id)
  assert.equal(saved?.archive, 'written')
  assert.equal(calls, 1)
  const file = join(root, saved!.file!)
  const md = await readFile(file, 'utf8')
  assert.equal(md, digestMarkdown(report))
  await appendFile(file, '今天尝试了小项目。')
  assert.equal((await files({ kind: 'digest', report })).status, 'written')
  assert.equal(await readFile(file, 'utf8'), md + '今天尝试了小项目。')
  await writeFile(file, '自己写的内容')
  assert.equal((await files({ kind: 'digest', report })).status, 'conflict')
  assert.equal(await readFile(file, 'utf8'), '自己写的内容')
  assert.equal(await a.enqueue(plan.id, plan.revision, true), undefined)
  time += 86400000
  await a.tick()
  assert.equal((await a.list()).runs.length, 1)
  time += 86400000
  await a.tick()
  assert.equal((await a.list()).runs[0].state, 'empty')
  assert.equal(calls, 1)
  assert.equal((await readdir(folder)).length, 1)
  const late = await a.save(
    plans({ enabled: true, time: '06:00', name: '错过本日时段' }),
  )
  assert.ok(late)
  await a.tick()
  assert.equal((await a.list()).plans[1].next, '2026-03-05 06:00')
  assert.equal(await a.remove(plan.id, plan.revision), true)
  assert.equal((await a.list()).runs.length, 2)
  await a.stop()
  await b.stop()
})

test('个人云学习日报仅机主可用，配置有版本保护，手动任务持久化并复用云端密钥', async (t) => {
  const db = new PGlite(),
    origin = 'https://test.invalid',
    key = randomUUID()
  let calls = 0
  const app = await createApp({
    origin,
    db,
    ai: {
      master: randomBytes(32).toString('hex'),
      send: async (url, init) => {
        assert.equal(url, 'https://api.deepseek.com/chat/completions')
        assert.equal(
          new Headers(init!.headers).get('authorization'),
          'Bearer ' + key,
        )
        const request = JSON.parse(String(init!.body))
        assert.equal(request.response_format.type, 'json_object')
        assert.equal(request.thinking.type, 'disabled')
        assert.equal(JSON.parse(request.messages[1].content).length, 2)
        assert.ok(!String(init!.body).includes('owner-private'))
        calls++
        return Response.json({
          choices: [{ message: { content: fakeContent(2) } }],
        })
      },
    },
    digests: { zone, now: () => base, send: async () => data() },
  })
  t.after(async () => {
    await app.close()
    await db.close()
  })
  const repo = repository(db)
  await repo.activate('owner', 'unused', 'unused')
  await db.query(
    "INSERT INTO accounts(id,name,salt,password_hash) VALUES(2,'guest','a','b')",
  )
  for (const id of [1, 2])
    await repo.login(digest('cookie' + id), {
      id,
      name: id === 1 ? 'owner' : 'guest',
      salt: id === 1 ? 'unused' : 'a',
      password_hash: id === 1 ? 'unused' : 'b',
    })
  const request = async (
    url: string,
    body?: object,
    who = 1,
    method: 'GET' | 'PATCH' | 'POST' | 'DELETE' = body ? 'POST' : 'GET',
  ) => {
    const res = await app.inject({
      method,
      url: '/api/' + url,
      headers: {
        host: 'test.invalid',
        origin,
        'x-tickroom': '1',
        cookie: cookieName + '=cookie' + who,
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      payload: body,
    })
    assert.equal(res.body.includes(key), false)
    return res
  }
  assert.equal((await request('digests', undefined, 0)).statusCode, 401)
  assert.equal((await request('digests', undefined, 2)).statusCode, 403)
  const config = plans({ name: 'owner-private', topics: ['owner-private'] })
  assert.equal((await request('digests/plans', { config }, 2)).statusCode, 403)
  assert.equal(
    (
      await request('digests/plans', {
        config: { ...config, archivePath: 'invalid' },
      })
    ).statusCode,
    422,
  )
  assert.equal(
    (
      await request(
        'ai',
        { kind: 'save', key, model: 'deepseek-flash', expected: null },
        1,
        'PATCH',
      )
    ).statusCode,
    200,
  )
  const selection = {
    sources: config.sources,
    topics: config.topics,
    window: config.window,
    perFeed: config.perFeed,
    mirror: false,
  }
  assert.equal((await request('digests/preview', selection, 2)).statusCode, 403)
  assert.equal(
    (
      await request('digests/preview', {
        ...selection,
        url: 'https://invalid.test',
      })
    ).statusCode,
    422,
  )
  const preview = await request('digests/preview', selection)
  assert.equal(preview.statusCode, 200)
  assert.equal(preview.json().items[0].title, 'org/Board')
  assert.equal(preview.body.includes('owner-private'), false)
  assert.equal(preview.body.includes('description'), false)
  assert.equal((await request('digests')).json().plans.length, 0)
  assert.equal((await request('digests')).json().runs.length, 0)
  assert.equal(calls, 0)
  const a = await request('digests/plans', { config })
  assert.equal(a.statusCode, 200)
  const initial = a.json()
  assert.equal((await request('digests/plans', { config })).statusCode, 409)
  const saved = (await request('digests/plans', { ...initial, config })).json()
  assert.equal(
    (await request('digests/plans', { ...initial, config })).statusCode,
    409,
  )
  assert.equal((await request('digests/runs', initial)).statusCode, 409)
  assert.equal((await request('digests/runs', saved, 2)).statusCode, 403)
  const run = await request('digests/runs', saved)
  assert.equal(run.statusCode, 202)
  const endpoint = 'digests/runs/' + run.json().id
  assert.equal((await request(endpoint, undefined, 2)).statusCode, 403)
  assert.equal((await request('digests/runs', saved)).statusCode, 409)
  let detail: RunDetail | undefined
  for (let i = 0; i < 150; i++) {
    detail = (await request(endpoint)).json()
    if (detail?.state === 'complete' && detail.archive === 'unavailable') break
    await new Promise((r) => setTimeout(r, 20))
  }
  assert.equal(detail?.state, 'complete')
  assert.equal(detail?.report?.mode, 'ai')
  assert.equal(calls, 1)
  assert.equal(
    (await request('digests/archive', { id: detail!.id }, 2)).statusCode,
    403,
  )
  assert.equal(
    (await request('digests/plans', saved, 1, 'DELETE')).statusCode,
    200,
  )
  assert.equal((await request(endpoint)).json().count, 2)
  assert.equal((await request('digests')).json().plans.length, 0)
})

test('资料全部不可用不计费，允许明确重试，成功后即便模型返回异常也不重扣', async (t) => {
  const db = new PGlite()
  let time = base,
    healthy = false,
    calls = 0,
    requests = 0
  await migrate(db)
  await repository(db).activate('owner', 'unused', 'unused')
  await migrateDigests(db)
  const worker = new DigestJobs(
    db,
    localFiles({}),
    {
      model: async () => 'deepseek-flash',
      summarize: async () => {
        calls++
        return '{"not":"an edition"}'
      },
    },
    {
      now: () => time,
      send: async () => {
        requests++
        return healthy ? data() : new Response(null, { status: 429 })
      },
    },
  )
  t.after(async () => {
    await worker.stop()
    await db.close()
  })
  const plan = (await worker.save(plans({ archive: false })))!
  const id = (await worker.enqueue(plan.id, plan.revision, true))!
  await worker.tick()
  const failed = await worker.detail(id)
  assert.equal(failed!.state, 'failed')
  assert.equal(failed!.error, 'feeds')
  assert.equal(failed!.checks[0].result, 'limited')
  assert.equal(calls, 0)
  time += 61_000
  healthy = true
  await worker.tick()
  assert.equal(requests, 1)
  assert.equal(
    await worker.enqueue(plan.id, plan.revision, true, randomUUID()),
    undefined,
  )
  assert.equal(await worker.enqueue(plan.id, plan.revision, true, id), id)
  assert.equal(
    await worker.enqueue(plan.id, plan.revision, true, id),
    undefined,
  )
  await worker.tick()
  const done = await worker.detail(id)
  assert.equal(done!.archive, 'off')
  assert.equal(done!.error, 'model_reply')
  assert.equal(done!.report!.mode, 'fallback')
  assert.equal(done!.report!.articles[0].summary, projects[0].description)
  assert.equal((await worker.latest()).latest?.count, 2)
  assert.equal(
    await worker.enqueue(plan.id, plan.revision, true, id),
    undefined,
  )
  assert.equal(await worker.exportAgain(id), true)
  await worker.tick()
  assert.equal((await worker.detail(id))!.archive, 'unavailable')
  assert.equal(calls, 1)
})

test('过期、手动模式、服务中断和撤销连接，均不会在后台重新调用模型', async (t) => {
  const db = new PGlite()
  let time = base,
    requests = 0
  await migrate(db)
  await repository(db).activate('owner', 'unused', 'unused')
  await migrateDigests(db)
  const worker = new DigestJobs(
    db,
    localFiles({}),
    { model: async () => undefined, summarize: async () => undefined },
    {
      now: () => time,
      send: async () => {
        requests++
        return data()
      },
    },
  )
  t.after(async () => {
    await worker.stop()
    await db.close()
  })
  const plan = (await worker.save(plans()))!
  const first = (await worker.enqueue(plan.id, plan.revision, true))!
  time += 86400000
  await worker.tick()
  assert.equal((await worker.detail(first))!.error, 'expired')
  const next = (await worker.enqueue(plan.id, plan.revision, true))!
  await db.query("UPDATE learning_runs SET state='writing' WHERE id=$1", [next])
  time += 9 * 60000
  await worker.tick()
  assert.equal((await worker.detail(next))!.error, 'interrupted')
  assert.equal(requests, 0)
  await worker.tick()
  assert.equal(requests, 0)
  assert.equal(await worker.enqueue(plan.id, plan.revision, true, next), next)
  await worker.tick()
  const fallback = await worker.detail(next)
  assert.equal(fallback?.error, 'no_model')
  assert.equal(fallback?.report?.mode, 'fallback')
  assert.equal(requests, 1)
  const plain = (await worker.save(
    plans({ summarize: false, archive: false, name: '纯摘录' }),
  ))!
  const third = (await worker.enqueue(plain.id, plain.revision, true))!
  await worker.tick()
  assert.equal((await worker.detail(third))?.report?.mode, 'plain')
  assert.equal(requests, 1)
  for (let n = 3; n <= 8; n++)
    assert.ok(await worker.save(plans({ name: '订阅 ' + n })))
  assert.equal(await worker.save(plans({ name: '第九份' })), undefined)
  assert.equal((await worker.list(1)).more, true)
})

test('模型仅接收条目文本，Markdown 中的外部标记和 URL 不会成为可执行内容', () => {
  const entries = parseFeed(
    'github',
    JSON.stringify({
      items: [
        github(
          'Example',
          '<div>Overview</div> ![[private]] **news** https://invalid.test/a',
        ),
      ],
    }),
    zone,
  )
  const edition = readEdition(
    fakeContent(1).replace('本地处理资料。', '**普通文本** <%= 73 %>'),
    entries,
  )
  const output = digestMarkdown({
    id: randomUUID(),
    day,
    zone,
    name: '早报',
    generated: new Date(base).toISOString(),
    checks: [{ source: 'github', result: 'ok', found: 1, count: 1 }],
    ...edition,
  })
  assert.ok(!output.includes('<%='))
  assert.ok(!output.includes('**普通文本**'))
  assert.ok(output.includes('https://github.com/org/Example'))
  assert.ok(!entries[0].description.includes('https://invalid.test'))
})
