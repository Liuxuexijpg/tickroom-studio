import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { zstdCompressSync } from 'node:zlib'
import { _electron } from 'playwright-core'
import executablePath from 'electron'

const root = mkdtempSync(join(tmpdir(), 'tickroom-journal-'))
const home = join(root, 'agent-fixtures')
const at = new Date()
at.setHours(10, 30, 0, 0)
const timestamp = at.toISOString()
const day = [
  at.getFullYear(),
  String(at.getMonth() + 1).padStart(2, '0'),
  String(at.getDate()).padStart(2, '0'),
].join('-')
writeFileSync(
  join(root, 'app-time.json'),
  JSON.stringify({
    enabled: false,
    paused: false,
    hidden: [],
    days: [
      {
        day,
        apps: [
          { app: 'code', seconds: 1500 },
          { app: 'obsidian', seconds: 480 },
        ],
      },
    ],
  }),
)
const fixture = (file, ...events) => {
  const path = join(home, file)
  mkdirSync(dirname(path), { recursive: true })
  const bytes = events.map((e) => Buffer.from(JSON.stringify(e) + '\n'))
  writeFileSync(
    path,
    Buffer.concat(
      path.endsWith('.zstd') ? bytes.map((b) => zstdCompressSync(b)) : bytes,
    ),
  )
}
const codex = (type, message) => ({
  timestamp,
  type: 'event_msg',
  payload: { type, message },
})
fixture(
  '.codex/sessions/2026/12/22/demo.jsonl',
  codex(
    'user_message',
    '帮我核对库存服务的联调参数，接口密钥=demoShouldNotAppear',
  ),
  codex('agent_message', '请求字段已经对齐，测试环境的回归检查通过。'),
)
for (const [index, message] of [
  '复核接口变更列表',
  '整理下周里程碑安排',
  '查一下测试环境的日志规范',
].entries()) {
  fixture('.codex/sessions/2026/12/22/demo-' + index + '.jsonl', {
    ...codex('user_message', message),
    timestamp: new Date(at.getTime() - 60000 * (index + 1)).toISOString(),
  })
}
const wb = (role, type, text) => ({
  role,
  timestamp: at.getTime() + 60000,
  type: 'message',
  content: [{ type, text }],
})
fixture(
  '.workbuddy/projects/fixture/demo.jsonl',
  wb('user', 'input_text', '<user_query>整理项目验收材料清单</user_query>'),
  wb('assistant', 'output_text', '已列出文档和演示清单，待补签字页。'),
)
fixture(
  '.dsh/sessions/a/b/test.v1.jsonl.zstd',
  { type: 'session' },
  {
    time: at.getTime() + 120000,
    type: 'user/message',
    data: {
      role: 'user',
      source: { kind: 'user' },
      content: [{ type: 'text', text: '整理周末的出游计划' }],
    },
  },
  {
    time: at.getTime() + 125000,
    type: 'assistant/message',
    data: {
      message: {
        role: 'assistant',
        content: [
          { type: 'reasoning', text: 'internal-only' },
          { type: 'text', text: '已整理两个备选路线。' },
        ],
      },
    },
  },
)
let app, page
const errors = []
async function shot(name) {
  if (!process.env.TICKROOM_SCREENSHOTS) return
  await page.evaluate(() => document.fonts.ready)
  await app.evaluate(async ({ BrowserWindow }) => {
    const web = BrowserWindow.getAllWindows()[0].webContents
    await web.capturePage(undefined, { stayHidden: true, stayAwake: true })
    web.invalidate()
  })
  await page.waitForTimeout(1150)
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  )
  const image = await app.evaluate(async ({ BrowserWindow }) =>
    (
      await BrowserWindow.getAllWindows()[0].webContents.capturePage(
        undefined,
        { stayHidden: true, stayAwake: true },
      )
    )
      .toPNG()
      .toString('base64'),
  )
  writeFileSync(
    join(process.env.TICKROOM_SCREENSHOTS, name + '.png'),
    Buffer.from(image, 'base64'),
  )
}
try {
  app = await _electron.launch({
    executablePath,
    args: ['.', '--disable-gpu', '--disable-renderer-backgrounding'],
    env: { ...process.env, TICKROOM_TEST_PROFILE: root },
    timeout: 120000,
  })
  page = await app.firstWindow({ timeout: 30000 })
  page.setDefaultTimeout(12000)
  page.on('pageerror', (e) => errors.push(e.message))
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false)
    globalThis.workCalls = []
    // The test process has no network transport for model calls.
    globalThis.fetch = async (url, init) => {
      if (url !== 'https://api.deepseek.com/chat/completions')
        throw Error('Unexpected destination')
      const request = JSON.parse(init.body)
      if (
        request.response_format?.type !== 'json_object' ||
        !request.max_tokens ||
        request.messages.length !== 2 ||
        request.stream !== false ||
        !request.model
      )
        throw Error('Expected bounded JSON output')
      globalThis.workCalls.push(request.messages)
      if (globalThis.workCalls.length === 1)
        return Response.json({
          choices: [
            {
              message: {
                content:
                  '{"items":[{"evidence":[999],"title":"不应写入","mark":"done","summary":"无对应请求"}]}',
              },
            },
          ],
        })
      const items = [
        {
          evidence: [1],
          title: '整理项目验收清单',
          summary: '梳理文档和演示清单，待补签字页。',
          mark: 'doing',
        },
        {
          evidence: [2],
          title: '核对库存接口联调参数',
          summary: '请求字段已对齐，测试环境回归通过。',
          mark: 'done',
        },
      ]
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify({ items }) } }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }
  })
  const click = (name) =>
    page.getByRole('button', { name, exact: true }).first().click()
  const read = () => page.evaluate(() => window.tickroom.load().value.data)
  const calls = () => app.evaluate(() => globalThis.workCalls)
  await page.locator('.app.studio').waitFor()
  await page.locator('.topWork').click()
  const panel = page.locator('.workCapture')
  await panel.waitFor()
  await shot('v14-读取来源')
  await click('读取今日记录')
  await panel.locator('.workClip').first().waitFor()
  assert.equal(await panel.locator('.workClip').count(), 6)
  assert.equal(await panel.locator('.compactClip').count(), 6)
  await panel.getByLabel('搜索工作片段').fill('验收')
  assert.equal(await panel.locator('.workClip').count(), 1)
  await panel.getByLabel('搜索工作片段').clear()
  await panel.locator('.agent-dsh').click()
  assert.equal(await panel.locator('.workClip').count(), 1)
  await panel.locator('.agentFilter').first().click()
  await panel.locator('.clipExpand').nth(2).click()
  assert.equal(await panel.locator('.workClip input:checked').count(), 0)
  const masked = await panel.getByLabel('请求 3').inputValue()
  assert.ok(!masked.includes('demoShouldNotAppear'))
  assert.ok(!(await panel.textContent()).includes('internal-only'))
  await panel.locator('.workClip input').nth(1).check()
  await panel.locator('.workClip input').nth(2).check()
  await panel.locator('.modelInline summary').click()
  await panel.locator('input[type=password]').fill('only-used-in-local-mock')
  await click('仅本次使用')
  assert.equal((await calls()).length, 0)
  await panel.getByLabel('搜索工作片段').fill('验收')
  await click('发送给 DeepSeek')
  await panel.getByText(/已展开全部勾选片段/).waitFor()
  assert.equal((await calls()).length, 0)
  await panel.locator('.clipOnly').click()
  await panel.getByLabel('请求 3').fill(masked + '。')
  await panel.evaluate((el) => el.closest('.dialogBody').scrollTo(0, 0))
  await shot('v14-勾选片段')
  await click('发送给 DeepSeek')
  await panel.getByText(/返回格式或来源编号不正确/).waitFor()
  assert.equal(await read(), null)
  assert.equal((await calls()).length, 1)
  assert.equal(await panel.locator('.workClip input:checked').count(), 2)
  await panel.locator('.usageClues summary').click()
  await panel.getByLabel('给 DeepSeek 附带 VS Code 用时').check()
  await panel.locator('.usageClues summary').click()
  assert.ok(
    (await panel.locator('.chosenApps').innerText()).includes(
      'VS Code 25 分钟',
    ),
  )
  await click('发送给 DeepSeek')
  await panel.locator('.workChoice').first().waitFor()
  const payload = (await calls())[1][1].content
  const first = JSON.parse((await calls())[0][1].content)
  assert.ok(Array.isArray(first))
  assert.equal(first.length, 2)
  assert.ok(!JSON.stringify(first).includes('VS Code'))
  assert.deepEqual(JSON.parse(payload).工作片段, first)
  assert.deepEqual(JSON.parse(payload).软件用时, [
    { 应用: 'VS Code', 当天分钟: 25 },
  ])
  assert.ok(!payload.includes('Obsidian'))
  assert.ok(
    !/demoShouldNotAppear|周末|internal-only|备选路线|codex|only-used-in/.test(
      payload,
    ),
  )
  assert.equal(await panel.locator('.workChoice').count(), 2)
  assert.equal(await read(), null)
  assert.equal(await panel.locator('.workChoice input:checked').count(), 0)
  await panel.getByLabel('选择工作 2').check()
  await panel.evaluate((el) => el.closest('.dialogBody').scrollTo(0, 0))
  await shot('v14-核对任务')
  await panel.locator('.journalPreview summary').click()
  assert.ok(
    (await panel.locator('.journalPreview').textContent()).includes(
      '字段已对齐',
    ),
  )
  await click('写入任务和日报')
  await panel.waitFor({ state: 'hidden' })
  const data = await read()
  assert.equal(data.tasks.length, 1)
  assert.equal(data.tasks[0].done, true)
  assert.ok(Object.values(data.reports)[0].includes('请求字段已对齐'))
  assert.ok(
    !/签字页|周末|备选路线|demoShouldNotAppear/.test(JSON.stringify(data)),
  )
  assert.equal(
    await page.evaluate(() =>
      /签字页|周末|备选路线|demoShouldNotAppear/.test(
        JSON.stringify([localStorage, sessionStorage]),
      ),
    ),
    false,
  )
  await page.keyboard.press('Alt+j')
  await click('读取今日记录')
  await panel.getByLabel('隐藏本机已记录的 1 条片段').check()
  assert.equal(await panel.locator('.workClip').count(), 5)
  await panel.getByLabel('隐藏本机已记录的 1 条片段').uncheck()
  await panel.locator('.workClip input').nth(2).check()
  await click('按条整理')
  assert.equal(await panel.getByLabel('选择工作 1').isDisabled(), true)
  await page.getByLabel('关闭弹窗', { exact: true }).click()
  await page
    .locator('.sidebar')
    .getByRole('button', { name: '复盘与档案', exact: true })
    .click()
  await page
    .locator('.archiveItem summary')
    .filter({ hasText: '工作日报' })
    .click()
  await page
    .locator('.archiveItem pre')
    .filter({ hasText: '字段已对齐' })
    .waitFor()
  await page.locator('.toast').waitFor({ state: 'hidden' })
  await shot('v14-工作日报')
  assert.equal((await calls()).length, 2)
  assert.deepEqual(errors, [])
  console.log(
    'Passed desktop worker, three agents, masked DeepSeek selection with mock transport, task confirmation, SQLite report, reload and duplicate checks.',
  )
} catch (e) {
  if (page) {
    const issue = await page
      .locator('.workCapture [role=alert]')
      .first()
      .textContent({ timeout: 500 })
      .catch(() => '')
    if (issue) console.log('Test issue', issue.slice(0, 180))
    await shot('v14-error').catch(() => {})
  }
  throw e
} finally {
  if (app) await app.close()
  rmSync(root, { recursive: true, force: true, maxRetries: 5 })
}
