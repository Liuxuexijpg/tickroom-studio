import { createServer } from 'node:http'
import { once } from 'node:events'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import assert from 'node:assert/strict'
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron } from 'playwright-core'
import executablePath from 'electron'
const root = mkdtempSync(join(tmpdir(), 'tickroom-desktop-'))
const profile = join(root, '应用数据')
const vault = join(root, '测试仓库')
const folder = join(root, '本机资料')
const errors = []
// A loopback stub deliberately sends no CORS headers. Nothing leaves this test process.
const requests = []
const model = createServer(async (req, res) => {
  let body = ''
  req.setEncoding('utf8')
  for await (const part of req) body += part
  requests.push({ body, url: req.url })
  const content = JSON.stringify({
    steps: [
      { title: '完成第一次练习', minutes: 25, taskId: 'ignored' },
      { title: '检查结果', minutes: 30 },
    ],
  })
  res.writeHead(200, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify({ choices: [{ message: { content } }] }))
})
let app, page
async function launch() {
  app = await _electron.launch({
    executablePath,
    args: ['.', '--disable-gpu', '--disable-renderer-backgrounding'],
    env: { ...process.env, TICKROOM_TEST_PROFILE: profile },
    timeout: 120000,
  })
  page = await app.firstWindow({ timeout: 18000 })
  page.setDefaultTimeout(7000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.log(msg.text().slice(0, 180))
  })
  await page.waitForLoadState('domcontentloaded')
  await page.locator('#root > *').first().waitFor({ state: 'attached' })
}
const button = (name) => page.getByRole('button', { name, exact: true }).first()
const click = (name) => button(name).click()
const nav = (name) =>
  page
    .locator('.app>.sidebar')
    .getByRole('button', { name, exact: true })
    .click()
async function select(folder) {
  await app.evaluate(({ dialog }, folder) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [folder],
    })
    dialog.showMessageBox = async () => ({
      response: 1,
      checkboxChecked: false,
    })
  }, folder)
}
async function verifyProfileIsolation() {
  const home = await page.evaluate(
    async () => (await window.tickroom.info()).value,
  )
  assert.equal(home.profileDirectory, profile)
  assert.equal(home.development, false)
  assert.deepEqual(
    await app.evaluate(({ app }) => [
      app.getPath('userData'),
      app.getPath('sessionData'),
    ]),
    [profile, profile],
  )
  // A second daily launch should release its process and reuse the first window.
  const env = { ...process.env, TICKROOM_TEST_PROFILE: profile }
  await app.evaluate(({ app }) => {
    globalThis.secondLaunch = false
    app.once('second-instance', () => {
      globalThis.secondLaunch = true
    })
  })
  await promisify(execFile)(executablePath, ['.', '--disable-gpu'], {
    env,
    timeout: 15000,
    windowsHide: true,
  })
  for (
    let i = 0;
    i < 40 && !(await app.evaluate(() => globalThis.secondLaunch));
    i++
  )
    await page.waitForTimeout(50)
  assert.equal(await app.evaluate(() => globalThis.secondLaunch), true)
  assert.equal(app.windows().length, 1)
  await page.evaluate(() =>
    localStorage.setItem('tickroom.server.url', 'https://daily.invalid'),
  )
  const dev = await _electron.launch({
    executablePath,
    args: [
      '.',
      '--tickroom-dev',
      '--disable-gpu',
      '--disable-renderer-backgrounding',
    ],
    env,
    timeout: 30000,
  })
  try {
    const scratch = await dev.firstWindow({ timeout: 18000 })
    await scratch.locator('.devProfileLabel').waitFor({ timeout: 8000 })
    assert.match(
      await dev.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0].getTitle(),
      ),
      /开发测试/,
    )
    const info = await scratch.evaluate(
      async () => (await window.tickroom.info()).value,
    )
    assert.equal(info.development, true)
    assert.equal(info.profileDirectory, join(profile, 'dev'))
    assert.notEqual(info.database, home.database)
    assert.equal(
      await scratch.evaluate(() => window.tickroom.load().value.data),
      null,
    )
    assert.equal(
      await scratch.evaluate(() => localStorage.getItem('tickroom.server.url')),
      null,
    )
    await scratch.evaluate(() =>
      localStorage.setItem('tickroom.server.url', 'https://dev.invalid'),
    )
    assert.equal(
      await scratch.evaluate(
        async () =>
          (await window.tickroom.runtime()).value.preferences.autoCheck,
      ),
      true,
    )
  } finally {
    await dev.close()
  }
  assert.equal(
    await page.evaluate(() => localStorage.getItem('tickroom.server.url')),
    'https://daily.invalid',
  )
}
const read = () => page.evaluate(() => window.tickroom.load().value)
const snap = async (name) => {
  if (!process.env.TICKROOM_SCREENSHOTS) return
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(1100)
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false)
  })
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  )
  const image = await app.evaluate(async ({ BrowserWindow }) => {
    const screen =
      await BrowserWindow.getAllWindows()[0].webContents.capturePage(
        undefined,
        { stayHidden: true, stayAwake: true },
      )
    return screen.toPNG().toString('base64')
  })
  if (image)
    writeFileSync(
      join(process.env.TICKROOM_SCREENSHOTS, name + '.png'),
      Buffer.from(image, 'base64'),
    )
}
try {
  mkdirSync(join(vault, '.obsidian'), { recursive: true })
  mkdirSync(folder)
  await launch()
  await page.locator('.app.studio .space .desktopStart').waitFor()
  assert.equal(await page.locator('.localWelcome').count(), 0)
  await snap('direct-start')
  assert.equal((await read()).data, null)
  assert.equal(await page.evaluate(() => typeof window.require), 'undefined')
  await click('导入备份')
  await page.locator('.desktopStart input[type=file]').waitFor()
  await click('连接个人云')
  await page.locator('.desktopStart input[type=url]').waitFor()
  await click('体验示例')
  await click('退出示例')
  assert.equal((await read()).data, null)
  await click('关闭快捷操作')
  await nav('总日程')
  await page
    .locator('.captureLine textarea')
    .fill('明天提交测试报告，每周六上午9点整理房间')
  await click('整理安排')
  await click('确认添加 2 项')
  const data = (await read()).data
  assert.equal(data.tasks.length, 2)
  assert.equal(
    await page.evaluate(() => localStorage.getItem('tickroom.workspace.v1')),
    null,
  )
  const runtime = () =>
    page.evaluate(async () => (await window.tickroom.runtime()).value)
  const shell = await runtime()
  assert.equal(shell.packaged, false)
  assert.equal(shell.canNotify, false)
  assert.equal(shell.home, undefined)
  assert.equal(shell.routine.evening, '')
  assert.equal(
    await page.evaluate(
      async () =>
        (
          await window.tickroom.routine({
            morning: '08:40',
            evening: '17:45',
            weekdaysOnly: true,
            ideaKey: true,
            planKey: false,
          })
        ).ok,
    ),
    true,
  )
  assert.equal(
    await page.evaluate(
      async () =>
        (
          await window.tickroom.routine({
            morning: '21:00',
            evening: '13:00',
            weekdaysOnly: true,
          })
        ).ok,
    ),
    false,
  )
  assert.equal((await runtime()).routine.morning, '08:40')
  assert.equal(shell.update.phase, 'unsupported')
  assert.equal(
    await page.evaluate(
      async () => (await window.tickroom.preference('startOnLogin', true)).ok,
    ),
    false,
  )
  assert.equal(
    await page.evaluate(
      async () => (await window.tickroom.preference('__proto__', true)).ok,
    ),
    false,
  )
  assert.equal(
    await page.evaluate(
      async () => (await window.tickroom.preference('autoCheck', false)).ok,
    ),
    true,
  )
  assert.equal(
    await page.evaluate(
      async () => (await window.tickroom.update('unknown')).ok,
    ),
    false,
  )
  const dispatch = async (channel, event) =>
    app.evaluate(
      ({ BrowserWindow }, { channel, event }) => {
        BrowserWindow.getAllWindows()[0].webContents.send(
          'runtime:' + channel,
          event,
        )
      },
      { channel, event },
    )
  for (const [kind, target] of [
    ['insight', '[name=insightText]'],
    ['capture', '.captureLine textarea'],
  ]) {
    await dispatch('intent', { kind })
    await page.locator('dialog[open] ' + target).waitFor()
    await page.keyboard.press('Escape')
    await page.locator('dialog[open]').waitFor({ state: 'hidden' })
  }
  await dispatch('intent', { kind: 'task', id: data.tasks[0].id })
  await page.locator('dialog[open]').waitFor()
  await dispatch('intent', { kind: 'settings' })
  await page.locator('dialog[open]').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('dialog[open]').waitFor({ state: 'hidden' })
  await dispatch('intent', { kind: 'settings' })
  await page.locator('.desktopSettings').waitFor()
  const simulated = {
    ...shell,
    packaged: true,
    canNotify: true,
    tray: true,
    startupAvailable: true,
    update: { phase: 'available', version: '1.0.0', bytes: 113000000 },
  }
  await dispatch('changed', simulated)
  await button('下载更新').waitFor()
  await snap('updates')
  await dispatch('changed', {
    ...simulated,
    update: { phase: 'downloading', percent: 40 },
  })
  await button('取消下载').waitFor()
  await dispatch('changed', {
    ...simulated,
    update: { phase: 'ready', version: '1.0.0' },
  })
  await button('重启并安装').waitFor()
  await dispatch('changed', await runtime())
  await button('重启并安装').waitFor({ state: 'hidden' })
  await select(folder)
  await click('更改数据库目录')
  await button('系统设置').waitFor()
  await page.waitForFunction(
    () =>
      location.href === 'tickroom://app/' &&
      document.querySelector('.app.studio'),
  )
  assert.deepEqual(
    (await read()).data.tasks,
    JSON.parse(JSON.stringify(data.tasks)),
  )
  await nav('系统设置')
  await select(vault)
  await click('选择仓库根目录')
  await page.getByLabel('仓库中的报告子目录').fill('自定义/日报与周报')
  await page.locator('.storageToggle input').check()
  await click('保存归档设置')
  await page.waitForFunction(
    async () => (await window.tickroom.info()).value?.autoArchive,
  )
  await snap('storage')
  await verifyProfileIsolation()
  await nav('复盘与档案')
  await click('写周报')
  await page.locator('dialog .aiReport').fill('# 独立测试报告\n\n工作进度')
  await click('存入档案')
  await page.locator('dialog[open]').waitFor({ state: 'hidden' })
  const target = join(vault, '自定义', '日报与周报')
  const files = readdirSync(target)
  assert.equal(files.length, 1)
  assert.equal(
    readFileSync(join(target, files[0]), 'utf8'),
    '# 独立测试报告\n\n工作进度',
  )
  await page.locator('.archiveItem summary').last().click()
  await app.evaluate(({ shell }) => {
    shell.openExternal = async (link) => {
      globalThis.lastObsidianLink = link
    }
  })
  await click('另存并在 Obsidian 打开')
  await page.getByText('已另存并请求 Obsidian 打开副本').waitFor()
  const opened = await app.evaluate(() => globalThis.lastObsidianLink)
  assert.equal(new URL(opened).searchParams.get('vault'), '测试仓库')
  assert.equal(
    new URL(opened).searchParams.get('file'),
    '自定义/日报与周报/' + files[0],
  )
  assert.equal(readdirSync(target).length, 1)
  const personalBefore = await read()
  await nav('项目管理')
  await click('联调示例')
  await page.locator('.projectChart').waitFor()
  await page.locator('.phaseGroup.current .phaseCount').click()
  await page.locator('.phaseTasks .taskLine').first().locator('button').click()
  await click('删除任务')
  await click('确认删除')
  await nav('复盘与档案')
  await click('写周报')
  await page.locator('dialog .aiReport').fill('示例报告不应写入真实仓库')
  await click('存入档案')
  await click('退出示例')
  assert.deepEqual(await read(), personalBefore)
  assert.equal(readdirSync(target).length, 1)
  await nav('任务清单')
  const repeated = page.locator('.inboxRow').filter({ hasText: '整理房间' })
  await repeated.locator('.deleteTask').click()
  await page
    .locator('.deletePrompt')
    .getByText(/后续的重复安排/)
    .waitFor()
  await click('确认删除')
  assert.equal((await read()).data.tasks.length, 1)
  await click('撤销')
  assert.deepEqual((await read()).data.tasks, personalBefore.data.tasks)
  await nav('系统设置')
  await click('列出「测试仓库」笔记')
  await page
    .locator('.vaultPanel')
    .getByText(/1 篇 Markdown/)
    .waitFor()
  const index = await page.evaluate(
    async () => (await window.tickroom.indexVault()).value,
  )
  assert.deepEqual(index, {
    vault: '测试仓库',
    files: ['自定义/日报与周报/' + files[0]],
  })
  await nav('灵感库')
  await page.getByText('＋ 随手记', { exact: true }).first().click()
  const sample = '本机随手记归档验证'
  const form = page.locator('dialog[open].modal')
  await form.locator('[name=insightText]').fill(sample)
  await form.locator('[name=insightReflection]').fill('保留这段手写感悟')
  await form.locator('[name=syncInsight]').waitFor()
  assert.ok(await form.locator('[name=syncInsight]').isChecked())
  await click('保存随手记')
  await page.locator('.noteBadge').filter({ hasText: '已写入' }).waitFor()
  const notesDir = join(vault, '刻间', '随手记')
  const md = readdirSync(notesDir)
  assert.equal(md.length, 1)
  const localNote = join(notesDir, md[0])
  assert.ok(readFileSync(localNote, 'utf8').includes('保留这段手写感悟'))
  writeFileSync(localNote, '\n补充线下感悟', { flag: 'a' })
  await page.locator('.ideaTitle').filter({ hasText: sample }).click()
  await click('带回感悟')
  assert.ok(
    (await form.locator('[name=insightReflection]').inputValue()).includes(
      '补充线下感悟',
    ),
  )
  await click('保存随手记')
  await page.locator('.noteBadge').filter({ hasText: '已写入' }).waitFor()
  assert.equal(readdirSync(notesDir).length, 1)
  const song = join(vault, '歌单.md')
  writeFileSync(song, '本地歌单')
  await page.getByText('＋ 随手记', { exact: true }).first().click()
  await form.locator('[name=insightText]').fill('落日和弦')
  await click('追加到已有笔记')
  await form.locator('.noteLeaf').filter({ hasText: '歌单' }).click()
  await form.locator('.appendPreview').getByText('本地歌单').waitFor()
  await click('确认追加并保存')
  await page
    .locator('.noteBadge')
    .filter({ hasText: '已追加到笔记末尾' })
    .waitFor()
  assert.ok(readFileSync(song, 'utf8').startsWith('本地歌单\n\n### '))
  assert.equal(readdirSync(notesDir).length, 1)
  await nav('系统设置')
  const message = await page.evaluate(
    async () =>
      (
        await window.tickroom.feedback({
          kind: 'create',
          revision: 0,
          title: '仅供本机测试的建议',
          area: '系统设置',
          type: 'improve',
          priority: 'medium',
          description: '保存到独立文件',
        })
      ).value,
  )
  assert.equal(message.items[0].number, 1)
  const points = await page.evaluate(
    async () => (await window.tickroom.snapshots()).value,
  )
  assert.ok(points.length >= 1)
  assert.ok(
    (
      await page.evaluate(
        async (day) => (await window.tickroom.snapshot(day)).value,
        points[0].day,
      )
    ).data.tasks,
  )
  const temporaryKey = crypto.randomUUID()
  if (process.platform === 'win32') {
    await nav('系统设置')
    const config = page.locator('.aiSettings')
    assert.equal(await config.locator('select').inputValue(), 'deepseek')
    await config.locator('input[type=password]').fill(temporaryKey)
    await click('保存到本机并启用')
    await config.getByText(/已加密保存并启用/).waitFor()
    assert.equal(await config.locator('input[type=password]').inputValue(), '')
    assert(
      !readFileSync(join(profile, 'model-credential.json'), 'utf8').includes(
        temporaryKey,
      ),
    )
    assert(
      !(await page.evaluate(() => JSON.stringify(localStorage))).includes(
        temporaryKey,
      ),
    )
    assert(!JSON.stringify(await read()).includes(temporaryKey))
  }
  await app.close()
  await launch()
  assert.equal((await runtime()).routine.evening, '17:45')
  assert.equal((await runtime()).routine.ideaKey, true)
  assert.equal(await page.locator('.desktopStart').count(), 0)
  assert.equal(
    await page.evaluate(() => localStorage.getItem('tickroom.server.url')),
    'https://daily.invalid',
  )
  if (process.platform === 'win32') {
    await page.locator('.local .connected').waitFor({ state: 'attached' })
    const saved = await page.evaluate(
      async () => (await window.tickroom.modelSettings()).value,
    )
    assert.equal(saved.model, 'deepseek-flash')
    assert.ok(!JSON.stringify(saved).includes(temporaryKey))
    const result = await page.evaluate(async (revision) => {
      const saved = await window.tickroom.chat(
        crypto.randomUUID(),
        {
          baseUrl: 'https://example.invalid',
          provider: 'local',
          model: 'deepseek-flash',
          saved: revision,
        },
        '',
        'test',
        'test',
      )
      if (saved.ok) return false
      const deleted = await window.tickroom.modelSettings({
        kind: 'forget',
        expected: revision,
      })
      return deleted.ok && !deleted.value.revision
    }, saved.revision)
    assert.ok(result)
    assert(!readdirSync(profile).includes('model-credential.json'))
  }
  assert.deepEqual(
    await page.evaluate(async () => (await window.tickroom.feedback()).value),
    message,
  )
  assert.equal((await runtime()).preferences.autoCheck, false)
  assert.equal((await read()).data.tasks.length, 2)
  assert.equal(
    Object.values((await read()).data.reports)[0],
    '# 独立测试报告\n\n工作进度',
  )
  await nav('系统设置')
  const exported = join(root, 'desktop-export.json')
  await app.evaluate(({ session }, file) => {
    session.defaultSession.once('will-download', (_event, item) => {
      item.setSavePath(file)
      item.once('done', (_event, status) => {
        globalThis.testBackup = status
      })
    })
  }, exported)
  await click('导出工作区 JSON')
  let completed
  for (let i = 0; i < 50 && !completed; i++) {
    completed = await app.evaluate(() => globalThis.testBackup)
    if (!completed) await page.waitForTimeout(100)
  }
  assert.equal(completed, 'completed')
  const json = readFileSync(exported, 'utf8')
  const saved = JSON.parse(json)
  assert.equal(saved.workspace.tasks.length, 2)
  assert.equal(JSON.stringify(saved).includes('仅供本机测试的建议'), false)
  assert.equal(saved.workspace.obsidianVault, '测试仓库')
  assert.equal(Object.values(saved.workspace.reports).length, 1)
  assert.ok(
    !json.includes('desktop.json') &&
      !json.includes('tickroom.sqlite') &&
      !json.includes('autoCheck'),
  )
  const backup = join(root, 'migration.json')
  writeFileSync(
    backup,
    JSON.stringify({
      format: 'tickroom-workspace',
      version: 1,
      savedAt: new Date().toISOString(),
      workspace: { ...data, tasks: [] },
    }),
  )
  await page
    .locator('input[accept=".json,application/json"]')
    .setInputFiles(backup)
  await click('确认恢复')
  await button('恢复至上次导入前').waitFor()
  assert.equal((await read()).data.tasks.length, 0)
  await select(folder)
  await click('恢复至上次导入前')
  await page.locator('.app.studio').waitFor()
  assert.equal((await read()).data.tasks.length, 2)
  model.listen(0, '127.0.0.1')
  await once(model, 'listening')
  await nav('系统设置')
  await page.locator('.aiSettings select').first().selectOption('local')
  await page.getByLabel('模型名称').fill('offline-test')
  await page
    .locator('.aiSettings input[type=url]')
    .fill('http://127.0.0.1:' + model.address().port + '/v1')
  await click('保存并启用')
  await nav('总日程')
  await click('智能规划')
  await page.getByLabel('目标名称').fill('练习计划')
  await click('AI 拆解目标')
  await button('确认写入日程').waitFor()
  assert.equal(requests.length, 1)
  assert.equal(requests[0].url, '/v1/chat/completions')
  assert.ok(
    !requests[0].body.includes('测试报告') &&
      !requests[0].body.includes('整理房间') &&
      !requests[0].body.includes(profile),
  )
  assert.equal((await read()).data.tasks.length, 2)
  await snap('ai-plan')
  await click('确认写入日程')
  const plan = (await read()).data
  assert.equal(plan.tasks.length, 4)
  assert.notEqual(plan.tasks[2].id, 'ignored')
  assert.equal(plan.tasks[2].goalId, plan.goals[0].id)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.locator('.app.studio').waitFor()
  assert.equal((await read()).data.tasks.at(-1).estimateMinutes, 30)
  assert.deepEqual(errors, [])
  console.log(
    'Desktop smoke passed: isolated profile, SQLite, directory change, report archive, restart, import, recovery, notification routing, update controls and AI planning.',
  )
} catch (error) {
  if (page && !page.isClosed())
    console.error(
      (
        await page
          .locator('body')
          .innerText({ timeout: 1500 })
          .catch(() => '')
      ).slice(0, 450),
      errors,
    )
  throw error
} finally {
  if (model.listening) {
    model.closeAllConnections()
    model.close()
  }
  if (app) await app.close().catch(() => {})
  rmSync(root, { recursive: true, force: true, maxRetries: 6, retryDelay: 250 })
}
