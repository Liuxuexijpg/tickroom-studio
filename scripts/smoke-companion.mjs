import assert from 'node:assert/strict'
import {
  mkdtempSync,
  writeFileSync,
  rmSync,
  mkdirSync,
  existsSync,
} from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { _electron } from 'playwright-core'
import executablePath from 'electron'
import { testAssistant } from './assistant-client.mjs'
import { initialWorkspace } from '../src/domain/seed.ts'
import { dateKey } from '../src/domain/dates.ts'

const profile = mkdtempSync(join(tmpdir(), 'tickroom-companion-'))
const day = dateKey()
const sample = initialWorkspace()
sample.projects = sample.projects.slice(0, 1)
sample.projects[0].stagePlans = { 'legacy-2': { start: day, end: day } }
sample.tasks = []
sample.sessions = [
  {
    source: 'p1',
    start: Date.parse(day + 'T08:00:00'),
    end: Date.parse(day + 'T08:25:00'),
    round: true,
  },
]
sample.notes = { 接口约定: '不向助手传递的正文' }
sample.noteLinks = { 接口约定: { projectId: 'p1' } }
const fixtures = join(
  profile,
  'agent-fixtures',
  '.codex',
  'sessions',
  '2026',
  '11',
  '25',
)
mkdirSync(fixtures, { recursive: true })
const message = (type, message) =>
  JSON.stringify({
    timestamp: new Date().toISOString(),
    type: 'event_msg',
    payload: { type, message },
  })
writeFileSync(
  join(fixtures, 'fixture.jsonl'),
  [
    message('user_message', '检查联调回执'),
    message('agent_message', '已修复接口回执，测试通过。'),
  ].join('\n') + '\n',
)
writeFileSync(
  join(profile, 'app-time.json'),
  JSON.stringify({
    enabled: false,
    paused: false,
    hidden: [],
    days: [
      {
        day,
        apps: [
          { app: 'code', seconds: 7200 },
          { app: 'codex', seconds: 2100 },
          { app: 'chrome', seconds: 752 },
        ],
      },
    ],
  }),
)
const errors = []
let app, page, codex, buddy
const button = (name) => page.getByRole('button', { name, exact: true }).first()
const click = (name) => button(name).click()
const nav = (name) =>
  page
    .locator('.app>.sidebar')
    .getByRole('button', { name, exact: true })
    .click()
const read = () => page.evaluate(() => window.tickroom.load().value.data)
const close = () => click('关闭弹窗')
async function shot(name, widget = false) {
  if (!process.env.TICKROOM_SCREENSHOTS) return
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(450)
  const image = await app.evaluate(async ({ BrowserWindow }, widget) => {
    const win = BrowserWindow.getAllWindows().find(
      (w) => w.webContents.getURL().endsWith('capsule.html') === widget,
    )
    const opts = { stayHidden: true, stayAwake: true }
    await win.webContents.capturePage(undefined, opts)
    await new Promise((r) => setTimeout(r, 200))
    return (await win.webContents.capturePage(undefined, opts))
      .toPNG()
      .toString('base64')
  }, widget)
  writeFileSync(
    join(process.env.TICKROOM_SCREENSHOTS, name + '.png'),
    Buffer.from(image, 'base64'),
  )
}
async function launch() {
  app = await _electron.launch({
    executablePath,
    args: ['.', '--disable-gpu', '--disable-renderer-backgrounding'],
    env: { ...process.env, TICKROOM_TEST_PROFILE: profile },
    timeout: 90000,
  })
  page = await app.firstWindow({ timeout: 30000 })
  page.setDefaultTimeout(9500)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('dialog', (d) => d.accept())
  await page.locator('.app.studio').waitFor()
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false),
  )
  assert.equal(
    await page.evaluate(
      async () => (await window.tickroom.info()).value.profileDirectory,
    ),
    profile,
  )
}
try {
  await launch()
  const base = await page.evaluate(
    async () => (await window.tickroom.companion()).value,
  )
  assert.deepEqual(base.clients, [])
  assert.equal(base.widget, false)
  assert.equal(
    await page.evaluate(
      async () => (await window.tickroom.usage()).value.enabled,
    ),
    false,
  )
  assert.ok(!existsSync(join(profile, 'tickroom-bridge.cjs')))
  assert.equal(
    (await page.evaluate((data) => window.tickroom.save(0, data), sample)).ok,
    true,
  )
  await page.reload()
  await page.locator('.focusHints').waitFor()
  await page.locator('.focusHints summary').click()
  await page.locator('.focusHints button').click()
  assert.equal(
    await page.locator('dialog input[type=number]').inputValue(),
    '25',
  )
  await page.locator('[name=extraTitle]').fill('协助现场排查网络')
  await shot('extra-work')
  await click('保存补记')
  await page.locator('.focusHints').waitFor({ state: 'detached' })
  const first = await read()
  assert.equal(first.tasks.length, 1)
  assert.equal(first.tasks[0].done, true)
  assert.equal(first.sessions.length, 1)
  assert.equal(Object.values(first.tasks[0].workStamps)[0].minutes, 25)
  await page.locator('.returnStrip summary').click()
  await page.locator('.returnStrip').getByText('更新现场').click()
  await page.getByLabel('上次停在').fill('联调已完成第一轮对比')
  await page.getByLabel('回来先做什么').fill('明天先回归异常分支')
  await page.getByLabel('关联笔记').selectOption({ label: '接口约定' })
  await click('保存工作现场')
  await page
    .locator('.returnStrip summary')
    .filter({ hasText: '明天先回归' })
    .waitFor()
  await page.reload()
  await page.locator('.returnStrip summary').click()
  await page.locator('.returnStrip').getByText('回到笔记').waitFor()
  await shot('continue-project')
  console.log(
    'Manual and focused work, linked notes, persistent project handoff passed',
  )
  await click('新建')
  await page.locator('.createGrid').getByText('补记工作').click()
  await page.locator('[name=extraTitle]').waitFor()
  await close()
  await nav('系统设置')
  await click('开启统计')
  await click('暂停统计')
  await click('继续统计')
  await click('关闭统计')
  await page.locator('.appUsageSettings').scrollIntoViewIfNeeded()
  await shot('usage-settings')
  await click('排除 Chrome')
  await page
    .getByRole('button', { name: '排除 Chrome', exact: true })
    .waitFor({ state: 'detached' })
  assert.deepEqual(
    await page.evaluate(
      async () => (await window.tickroom.usage()).value.hidden,
    ),
    ['chrome'],
  )
  await click('仅授权查询 Codex')
  const code = await page.getByLabel('Codex 配置').inputValue()
  assert.ok(
    code.includes('codex mcp add tickroom') &&
      code.includes('tickroom-bridge.cjs') &&
      !code.includes('pipe'),
  )
  codex = testAssistant(profile, 'codex')
  buddy = testAssistant(profile, 'workbuddy')
  await codex.init()
  await buddy.init()
  await buddy.call('get_today', {}, true)
  const projects = await codex.call('list_projects')
  assert.equal(projects.items[0].id, 'p1')
  const project = await codex.call('get_project', { projectId: 'p1' })
  assert.equal(project.last.next, '明天先回归异常分支')
  assert.ok(!JSON.stringify(project).includes('不向助手'))
  const request = {
    projectId: 'p1',
    title: '校验重复回执',
    due: day,
    priority: 'high',
  }
  await codex.call('propose_task', request, true)
  assert.equal((await codex.call('get_risks')).today, day)
  await click('允许提交建议 Codex')
  await button('改为只读 Codex').waitFor()
  const draft = await codex.call('propose_task', request)
  assert.equal(draft.status, 'pending')
  assert.equal((await codex.call('propose_task', request)).id, draft.id)
  assert.equal((await read()).tasks.length, 1)
  await click('授权连接 WorkBuddy')
  const settings = JSON.parse(
    await page.getByLabel('WorkBuddy 配置').inputValue(),
  )
  assert.equal(settings.mcpServers.tickroom.args[1], 'workbuddy')
  await buddy.call('get_proposal', { id: draft.id }, true)
  const ignored = await buddy.call('propose_task', { title: '不要写入' })
  await click('助手建议 2')
  await shot('assistant-confirm')
  await page
    .locator('.assistantCard')
    .filter({ hasText: '不要写入' })
    .getByText('忽略')
    .click()
  assert.equal(
    (await buddy.call('get_proposal', { id: ignored.id })).status,
    'dismissed',
  )
  await click('确认执行')
  await page.locator('.assistantCard').waitFor({ state: 'detached' })
  assert.equal(
    (await codex.call('get_proposal', { id: draft.id })).status,
    'applied',
  )
  await close()
  const tasks = await codex.call('get_today')
  assert.equal(tasks.items[0].id, draft.id)
  const taskId = draft.id
  const suggest = async (name, args) => {
    const proposal = await codex.call(name, args)
    await click('助手建议 1')
    await click('确认执行')
    await page.locator('.assistantCard').waitFor({ state: 'detached' })
    assert.equal(
      (await codex.call('get_proposal', { id: proposal.id })).status,
      'applied',
    )
    await close()
  }
  await suggest('propose_project', {
    projectId: 'p1',
    progress: 78,
    stoppedAt: '联调第二轮检查',
    next: '检查日志',
    taskId,
  })
  assert.equal((await read()).projects[0].progress, 78)
  await suggest('propose_split', {
    taskId,
    steps: [
      { title: '核对联调样例', minutes: 10 },
      { title: '复核结果', minutes: 15 },
    ],
  })
  await suggest('propose_delay', {
    projectId: 'p1',
    stageId: 'legacy-2',
    days: 3,
  })
  assert.notEqual((await read()).projects[0].stagePlans['legacy-2'].end, day)
  await suggest('propose_handoff', {
    projectId: 'p1',
    done: '已验证返回码',
    pending: '待核对日志',
    next: '回归校验',
    taskId,
  })
  assert.equal((await read()).projects[0].returnPoint.next, '回归校验')
  await suggest('propose_focus', { taskId, minutes: 25 })
  assert.equal((await read()).timer.phase, 'running')
  const narrow = await buddy.call('propose_task', { title: '窄屏检查提醒' })
  await page.locator('.assistantCount').waitFor()
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setContentSize(845, 650),
  )
  await page.waitForFunction(() => window.innerWidth < 900)
  await page.locator('.companionPanel').scrollIntoViewIfNeeded()
  await shot('narrow-settings')
  for (const width of [845, 985, 1110, 1270, 1430]) {
    await app.evaluate(
      ({ BrowserWindow }, width) =>
        BrowserWindow.getAllWindows()[0].setContentSize(width, 650),
      width,
    )
    await page.waitForFunction(
      (width) => Math.abs(window.innerWidth - width) < 3,
      width,
    )
    const header = await page.locator('.top').evaluate((el) => {
      const children = [...el.children].filter((child) => child.clientWidth)
      const timer = el.querySelector('.focuspill')
      const controls = [...timer.querySelectorAll('button')]
      return {
        inner: el.scrollWidth,
        available: el.clientWidth,
        clock: timer.scrollWidth,
        clockBox: timer.clientWidth,
        overlap: children.some(
          (c, i) =>
            i > 0 &&
            c.getBoundingClientRect().left <
              children[i - 1].getBoundingClientRect().right - 1,
        ),
        controls:
          controls.length === 2 &&
          controls.every((c) => c.clientWidth >= 36 && c.clientHeight <= 35),
      }
    })
    assert.ok(
      header.inner <= header.available + 1 &&
        header.clock <= header.clockBox + 1 &&
        !header.overlap &&
        header.controls,
      width + ' ' + JSON.stringify(header),
    )
  }
  await click('助手建议 1')
  await click('忽略')
  assert.equal(
    (await buddy.call('get_proposal', { id: narrow.id })).status,
    'dismissed',
  )
  await close()
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setContentSize(1420, 900),
  )
  const popup = app.waitForEvent('window', { timeout: 10000 })
  await click('开启悬浮窗')
  const widget = await popup
  widget.setDefaultTimeout(9000)
  await widget.locator('#focus.active').waitFor()
  assert.equal(await widget.evaluate(() => typeof window.tickroom), 'undefined')
  assert.ok(
    !(await widget.locator('body').innerText()).includes('校验重复回执'),
  )
  await shot('floating', true)
  await widget.locator('[data-act=extraWork]').click()
  await page.locator('dialog [name=extraTitle]').waitFor()
  await close()
  await widget.locator('[data-act=dismiss]').click()
  await page.waitForFunction(
    async () => !(await window.tickroom.companion()).value.widget,
  )
  await suggest('propose_work', {
    taskId,
    title: request.title,
    summary: '测试回执已核对',
    mark: 'done',
    minutes: 8,
  })
  assert.ok((await read()).tasks.find((t) => t.id === taskId).done)
  assert.ok(
    JSON.stringify(await buddy.call('get_weekly_report')).includes(
      '测试回执已核对',
    ),
  )
  await click('查看助手建议')
  const row = page
    .locator('.opItem')
    .filter({ hasText: '新建任务 · 校验重复回执' })
  await row.locator('summary').click()
  await row.getByText('现在 · 完成').waitFor()
  await row.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await shot('v20-records')
  await close()
  await click('断开 Codex')
  await codex.call('list_projects', {}, true)
  assert.ok((await buddy.call('list_projects')).total)
  assert.equal((await read()).tasks.length, 4)
  console.log(
    'Windows pipe, thirteen MCP tools, scoped decisions, clock, widget and per-client revocation passed',
  )
  await click('整理今日工作')
  await click('读取今日记录')
  await page.locator('.usageClues summary').click()
  await page.locator('.usageList').getByText('有会话').waitFor()
  assert.equal(await page.locator('.usageList input:checked').count(), 0)
  await shot('automatic-candidates')
  await click('查看补记候选')
  assert.equal(await page.getByLabel('选择工作 1').isChecked(), false)
  await page.getByLabel('选择工作 1').check()
  await page.getByLabel('实际用时 1').fill('15')
  await click('写入任务和日报')
  await page.locator('.workCaptureModal').waitFor({ state: 'detached' })
  assert.equal((await read()).tasks.length, 5)
  assert.ok(JSON.stringify((await read()).reports).includes('15 分钟'))
  await click('整理今日工作')
  await page.locator('.usageClues summary').click()
  await page
    .locator('.usageList>div')
    .first()
    .getByRole('button', { name: '补记' })
    .click()
  await page.getByLabel('补充工作的内容').fill('和客户核对测试数据')
  await click('加入补记候选')
  assert.equal(await page.getByLabel('实际用时 1').inputValue(), '')
  assert.equal(await page.getByLabel('选择工作 1').isChecked(), false)
  await close()
  assert.ok(!JSON.stringify(await read()).includes('VS Code'))
  await nav('系统设置')
  await page.locator('.excludeApps summary').click()
  await click('清除全部软件用时')
  await page.waitForFunction(
    async () => !(await window.tickroom.usage()).value.days.length,
  )
  assert.deepEqual(errors, [])
  await app.close()
  app = undefined
  await buddy.call('get_today', {}, true)
  await launch()
  assert.equal((await buddy.call('list_projects')).total, 1)
  assert.ok(Object.keys((await read()).operations).length >= 7)
  await codex.call('list_projects', {}, true)
  assert.equal((await read()).tasks.length, 5)
  assert.deepEqual(errors, [])
  console.log(
    'Selected usage hints, candidates, report, retained grants and disabled channels passed',
  )
} catch (e) {
  if (page && !page.isClosed()) {
    console.error(
      'Isolated window at failure',
      (
        await page
          .locator('body')
          .innerText({ timeout: 3000 })
          .catch(() => '')
      ).slice(-730),
      errors,
    )
    await shot('companion-error').catch(() => {})
  }
  throw e
} finally {
  codex?.close()
  buddy?.close()
  if (app) await app.close()
  rmSync(profile, {
    recursive: true,
    force: true,
    maxRetries: 4,
    retryDelay: 180,
  })
}
