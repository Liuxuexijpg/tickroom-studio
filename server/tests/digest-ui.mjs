// A disposable cloud account, synthetic news, a mock AI transport and a
// temporary vault. No external services or browser profiles are used.
import assert from 'node:assert/strict'
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  existsSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { randomBytes, randomUUID } from 'node:crypto'
import { join, resolve } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { chromium, webkit, devices } from 'playwright-core'
import { createApp } from '../src/app.ts'
import { repository } from '../src/data.ts'
import { digest, cookieName } from '../src/auth.ts'

const root = mkdtempSync(join(tmpdir(), 'tickroom-digest-ui-'))
const directory = join(root, '刻间', '学习日报')
mkdirSync(directory, { recursive: true })
const origin = 'https://test.invalid'
const secret = randomUUID()
const headers = {
  host: 'test.invalid',
  origin,
  'x-tickroom': '1',
  cookie: cookieName + '=' + randomUUID(),
}
const db = new PGlite()
const now = new Date()
const yesterday = new Date(+now - 86400000).toISOString()
let calls = 0
const texts = [
  [
    '这是一款面向图文问答的模型，给出了适用任务和可用的加载方式。',
    '可用自己的两张测试截图比较细节识别能力。',
  ],
  [
    '这个项目将接口变更集中成清单，按影响范围逐条展示。',
    '联调前可以先列出破坏兼容性的修改。',
  ],
  [
    '作者研究了文档图像中表格的位置与结构如何影响问答效果。',
    '在自己的样本上验证，论文结论不一定能直接迁移。',
  ],
  [
    '这份说明介绍了评估工具调用质量的方法。',
    '可以给同一个请求设计可复现的成功标准。',
  ],
  [
    '研究团队分享了机器人的视觉和语言联合训练方法。',
    '观察指令和执行动作之间如何对齐。',
  ],
]
const ai = {
  master: randomBytes(32).toString('hex'),
  send: async (url, init) => {
    assert.equal(url, 'https://api.deepseek.com/chat/completions')
    assert.equal(
      new Headers(init.headers).get('Authorization'),
      'Bearer ' + secret,
    )
    const data = JSON.parse(JSON.parse(init.body).messages[1].content)
    assert.equal(data.length, 5)
    calls++
    return Response.json({
      choices: [
        {
          message: {
            content: JSON.stringify({
              lead: '今天可以从两件事入手。先看图文模型能否读懂表格，再尝试把接口变更清单用在联调前的检查里。',
              items: texts.map(([summary, reason], i) => ({
                index: i + 1,
                summary,
                reason,
              })),
              practice: {
                index: 2,
                text: '找出最近一次接口变更，写下请求参数、返回字段和可能受影响的调用方。',
              },
            }),
          },
        },
      ],
    })
  },
}
async function send(url) {
  const host = new URL(url).hostname
  if (host === 'huggingface.co') return new Response('', { status: 503 })
  if (host === 'hf-mirror.com')
    return Response.json([
      {
        id: 'VistaLab/Vista-VL-7B',
        likes: 1642,
        downloads: 18600,
        createdAt: yesterday,
        trendingScore: 368,
        tags: ['image-text-to-text'],
        pipeline_tag: 'image-text-to-text',
      },
    ])
  if (host === 'api.github.com')
    return Response.json({
      items: [
        {
          full_name: 'example/api-diff',
          created_at: yesterday,
          stargazers_count: 735,
          description: 'Compare two OpenAPI documents.',
          language: 'TypeScript',
        },
      ],
    })
  if (host === 'export.arxiv.org')
    return new Response(
      '<feed><entry><title>Understanding tables in document images</title><published>' +
        yesterday +
        '</published><id>https://arxiv.org/abs/2601.12345</id><summary>Evaluation</summary></entry></feed>',
    )
  if (['deepmind.google', 'openai.com'].includes(host))
    return new Response(
      '<rss><channel><item><title>' +
        (host === 'openai.com'
          ? 'Evaluating tool use'
          : 'Learning to follow visual instructions') +
        '</title><pubDate>' +
        yesterday +
        '</pubDate><link>https://' +
        host +
        '/blog/example/</link></item></channel></rss>',
    )
  throw Error('Unexpected host')
}
const app = await createApp({
  db,
  origin,
  root: resolve('../dist'),
  obsidian: { root, digestDirectory: directory, vault: 'DemoVault' },
  digests: { send, now: () => +now },
  ai,
})
const repo = repository(db)
const issues = []
let browser, page
const btn = (where, name) =>
  where.getByRole('button', { name, exact: true }).first()
const click = (where, name) => btn(where, name).click()

async function open(options) {
  const p = await browser.newPage({
    ...options,
    timezoneId: 'Asia/Shanghai',
    deviceScaleFactor: 1,
    serviceWorkers: 'block',
  })
  p.setDefaultTimeout(30000)
  p.on('pageerror', (e) => issues.push(e.message))
  await p.route('**/*', async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    if (url.origin !== origin) return route.abort()
    const res = await app.inject({
      method: req.method(),
      url: url.pathname + url.search,
      headers: { ...req.headers(), ...headers },
      payload: req.postData() || undefined,
    })
    await route.fulfill({
      status: res.statusCode,
      headers: {
        'content-type': res.headers['content-type'] || 'application/json',
        'x-tickroom-format': res.headers['x-tickroom-format'],
        'x-tickroom-version': res.headers['x-tickroom-version'],
      },
      body: res.rawPayload,
    })
  })
  await p.goto(origin)
  await p.locator('.cloudBadge.ready').waitFor()
  return p
}
async function capture(p, name) {
  await p.evaluate(async () => document.fonts.ready)
  if (name !== 'v15-预览')
    await p.evaluate(() => {
      document.querySelector('.scroll')?.scrollTo(0, 0)
      window.scrollTo(0, 0)
    })
  await p.locator('.toast').waitFor({ state: 'hidden' })
  if (process.env.SCREEN_DIR)
    await p.screenshot({
      path: join(process.env.SCREEN_DIR, name + '.png'),
      animations: 'disabled',
    })
  const over = await p.evaluate(() =>
    [
      document.documentElement,
      ...document.querySelectorAll(
        '.digestMain,.digestForm,.dfBlock,.digestLayout,.digestArticle,.digestPlanTools,.digestPaper,.digestEntry,.digestLink',
      ),
    ]
      .filter((e) => e.scrollWidth - e.clientWidth > 1)
      .map((e) => [e.className, e.scrollWidth, e.clientWidth]),
  )
  assert.deepEqual(over, [], name + JSON.stringify(over))
}
try {
  await repo.activate('tester', 'unused', 'unused')
  await repo.login(digest(headers.cookie.split('=')[1]), {
    id: 1,
    name: 'tester',
    salt: 'unused',
    password_hash: 'unused',
  })
  const key = await app.inject({
    method: 'PATCH',
    url: '/api/ai',
    headers,
    payload: {
      kind: 'save',
      expected: null,
      model: 'deepseek-flash',
      key: secret,
    },
  })
  assert.equal(key.statusCode, 200)
  browser = await chromium.launch({
    executablePath:
      process.env.CHROME ||
      [
        'C:/Program Files/Google/Chrome/Application/chrome.exe',
        '/usr/bin/chromium',
        '/usr/bin/google-chrome',
      ].find((f) => existsSync(f)),
  })
  page = await open({ viewport: { width: 1440, height: 960 } })
  await click(page.locator('.sidebar'), '学习中心')
  await click(page, '学习日报')
  await page.locator('.digestWelcome').waitFor()
  await capture(page, 'v15-开始')
  await click(page, '新建订阅')
  const form = page.locator('.digestForm')
  assert.equal(await form.getByLabel('生成时间').inputValue(), '08:00')
  assert.equal(
    await form.getByLabel('定时生成').getAttribute('aria-pressed'),
    'false',
  )
  await click(form, '工作日')
  await form.getByLabel('生成时间').fill('08:30')
  await form.getByLabel('定时生成').click()
  await form.locator('.hintCheck input').check()
  await form.locator('select').nth(1).selectOption('1')
  await click(form, '多模态')
  await click(form, '智能体')
  assert.ok(await form.getByLabel('自动存入 Obsidian').isChecked())
  assert.ok(await form.getByLabel('DeepSeek 中文归纳').isChecked())
  await capture(page, 'v15-订阅')
  await click(form, '预览选题')
  await form.locator('.previewSources').getByText('example/api-diff').waitFor()
  assert.equal(calls, 0)
  assert.equal(readdirSync(directory).length, 0)
  await form
    .locator('.digestPreview')
    .evaluate((e) => e.scrollIntoView({ block: 'center' }))
  await capture(page, 'v15-预览')
  await click(form, '收起预览')
  await click(form, '保存并生成')
  await page
    .locator('.digestArchive')
    .getByText('已存入 Obsidian')
    .waitFor({ timeout: 20000 })
  assert.equal(calls, 1)
  await capture(page, 'v15-电脑日报')
  assert.equal(await page.locator('.digestEntry').count(), 5)
  await click(page, 'GitHub 1')
  assert.equal(await page.locator('.digestEntry').count(), 1)
  assert.equal(
    await page.locator('.digestLink a').getAttribute('href'),
    'https://github.com/example/api-diff',
  )
  await click(page, '加入学习任务')
  const modal = page.locator('dialog[open]')
  assert.equal(await modal.locator('select[name=source]').inputValue(), 'study')
  assert.match(
    await modal.locator('textarea[name=title]').inputValue(),
    /接口变更/,
  )
  await click(modal, '保存')
  await page.locator('.cloudBadge.ready').waitFor()
  await page.locator('.practiceResult button').click()
  await modal.locator('[name=practiceResult]').fill('复现接口返回字段差异')
  await modal.locator('[name=status]').selectOption('done')
  await click(modal, '保存')
  await page.locator('.cloudBadge.ready').waitFor()
  await page.reload()
  await page.locator('.cloudBadge.ready').waitFor()
  await click(page.locator('.sidebar'), '学习中心')
  await click(page, '学习日报')
  await page
    .locator('.practiceResult')
    .filter({ hasText: '复现接口返回字段差异' })
    .waitFor()
  assert.equal(await page.locator('.practiceResult').count(), 1)
  const files = readdirSync(directory)
  assert.equal(files.length, 1)
  const md = readFileSync(join(directory, files[0]), 'utf8')
  assert.ok(
    md.includes('## 我的思考') &&
      md.includes('经 hf-mirror.com') &&
      !md.includes(secret),
  )
  assert.ok(
    (await repo.load(1, -1)).data.tasks.find(
      (t) =>
        t.area === 'study' &&
        t.description?.includes('github.com/example/api-diff'),
    ),
  )
  const desktop = page
  const mobile = await open(devices['Pixel 7'])
  page = mobile
  await mobile.locator('.digestToday').tap()
  await mobile.locator('.digestArticle').waitFor()
  await capture(mobile, 'v15-手机日报')
  const manage = mobile.locator('.digestMobile button').first()
  await manage.click()
  await click(mobile, '暂停定时')
  await btn(mobile.locator('.digestMobile'), '开启定时').waitFor()
  await capture(mobile, 'v15-手动日报')
  await manage.click()
  await click(mobile, '编辑')
  await mobile.getByLabel('订阅名称').fill('研究进展')
  await capture(mobile, 'v15-手机订阅')
  await click(mobile, '保存订阅')
  await mobile
    .locator('.digestPlan')
    .getByText('研究进展')
    .waitFor({ state: 'attached' })
  await click(mobile, '开启定时')
  await click(mobile, '确认开启')
  await mobile.locator('.digestMobile').getByText(/下次/).waitFor()
  await click(mobile, '往期')
  await mobile.locator('.digestHistoryList button').first().click()
  await mobile.setViewportSize({ width: 320, height: 800 })
  await capture(mobile, 'v15-窄屏')
  page = desktop
  await page.bringToFront()
  await click(page, '刷新日报')
  await page.locator('.digestPlan').getByText('研究进展').waitFor()
  await page.evaluate(() => (document.documentElement.dataset.theme = 'dark'))
  await click(page, '全部 5')
  await capture(page, 'v15-夜间日报')
  await click(page, '删除订阅')
  await click(page, '确认删除')
  await page.locator('.digestPlanTools').waitFor({ state: 'hidden' })
  await page.locator('.digestArticle').waitFor()
  assert.equal(readdirSync(directory).length, 1)
  assert.equal(calls, 1)
  if (process.argv.includes('--webkit')) {
    await browser.close()
    browser = await webkit.launch({ timeout: 70000 })
    page = await open(devices['iPhone 13'])
    await page.locator('.digestToday').tap()
    await page.locator('.digestArticle').waitFor()
    await capture(page, 'v15-iPhone')
    await page.locator('.digestMobile button').first().tap()
    await btn(page, '新建订阅').tap()
    await page.locator('.digestForm').waitFor()
    await capture(page, 'v15-iPhone订阅')
  }
  assert.deepEqual(issues, [])
  console.log(
    'Passed desktop and phone digest creation, filtering, task draft, archive, pause, edit, deletion and history checks.',
  )
} catch (error) {
  if (page && !page.isClosed()) {
    console.error(
      issues,
      (
        await page
          .locator('body')
          .innerText()
          .catch(() => '')
      ).slice(-700),
    )
    if (process.env.SCREEN_DIR)
      await page
        .screenshot({ path: join(process.env.SCREEN_DIR, 'v15-error.png') })
        .catch(() => {})
  }
  throw error
} finally {
  await browser?.close()
  await app.close()
  await db.close()
  rmSync(root, { recursive: true, force: true, maxRetries: 4 })
}
