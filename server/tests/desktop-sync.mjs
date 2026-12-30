import { testAssistant } from '../../scripts/assistant-client.mjs'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import assert from 'node:assert/strict'
import { _electron } from 'playwright-core'
import executablePath from 'electron'

// Share the test HTTPS server with a real Electron window. Trust only this ephemeral
// certificate's public key for this isolated test process, never a production site.
export async function desktopSync({ origin, directory, spki, secret, mobile }) {
  console.log(
    'Testing Electron cloud window and mobile against the same disposable account',
  )
  const fixture = join(
    directory,
    'isolated-desktop',
    'agent-fixtures',
    '.workbuddy',
    'projects',
    'demo',
  )
  mkdirSync(fixture, { recursive: true })
  writeFileSync(
    join(fixture, 'work.jsonl'),
    [
      {
        type: 'message',
        timestamp: Date.now(),
        role: 'user',
        content: [{ type: 'input_text', text: '整理取件记录' }],
      },
      {
        type: 'message',
        timestamp: Date.now(),
        role: 'assistant',
        content: [{ type: 'output_text', text: '已补充当日取件方式' }],
      },
    ]
      .map((m) => JSON.stringify(m))
      .join('\n'),
  )
  const app = await _electron.launch({
    executablePath,
    args: [
      resolve('..'),
      '--disable-gpu',
      '--disable-renderer-backgrounding',
      '--ignore-certificate-errors-spki-list=' + spki,
    ],
    env: {
      ...process.env,
      TICKROOM_TEST_PROFILE: join(directory, 'isolated-desktop'),
    },
    timeout: 120000,
  })
  try {
    const local = await app.firstWindow()
    local.setDefaultTimeout(16000)
    await local.locator('.app.studio .desktopStart').waitFor()
    const data = () => local.evaluate(() => window.tickroom.load().value.data)
    assert.equal(await data(), null)
    const opened = await local.evaluate(
      (address) => window.tickroom.openCloud(address),
      origin,
    )
    assert.equal(opened.ok, true, 'private HTTPS app window loaded')
    const web = app
      .windows()
      .find((win) => win !== local && win.url() === origin + '/')
    assert.ok(web)
    web.setDefaultTimeout(15000)
    assert.equal(await web.evaluate(() => typeof window.tickroom), 'undefined')
    assert.equal(await web.evaluate(() => typeof window.require), 'undefined')
    await web.locator('[name=username]').fill('tester')
    await web.locator('[name=password]').fill(secret)
    await web.locator('.cloudLogin button[type=submit]').click()
    await web.locator('.cloudBadge.ready').waitFor()
    await web
      .locator('.sidebar')
      .getByRole('button', { name: '知识库', exact: true })
      .click()
    await web
      .locator('.libraryTabs')
      .getByRole('button', { name: 'Obsidian' })
      .click()
    await web.locator('.serverLibrary').getByText('全部展开').click()
    await web
      .locator('.libraryList button')
      .filter({ hasText: '思考的习惯' })
      .click()
    await web
      .locator('.noteProse h1')
      .filter({ hasText: '思考的习惯' })
      .waitFor()
    assert.equal(await web.locator('.noteProse img').count(), 0)
    assert.equal(await data(), null)
    await web
      .locator('.sidebar')
      .getByRole('button', { name: '任务清单', exact: true })
      .click()
    const row = web.locator('.inboxRow').filter({ hasText: '领取资料' })
    await row.locator('.received').click()
    await web.locator('.cloudBadge.ready').waitFor()
    await mobile.bringToFront()
    await mobile.reload()
    await mobile.locator('.cloudBadge.ready').waitFor()
    await mobile
      .locator('.agendaRow')
      .filter({ hasText: '领取资料' })
      .first()
      .locator('.agendaDue')
      .click()
    assert.equal(
      await mobile.locator('dialog [name=status]').inputValue(),
      'doing',
    )
    await mobile.locator('dialog [name=title]').fill('已确认取件时间')
    await mobile.getByRole('button', { name: '保存', exact: true }).click()
    await mobile.locator('.cloudBadge.ready').waitFor()
    await web.reload()
    await web.locator('.cloudBadge.ready').waitFor()
    await web
      .locator('.sidebar')
      .getByRole('button', { name: '任务清单', exact: true })
      .click()
    await web
      .locator('.inboxRow')
      .filter({ hasText: '已确认取件时间' })
      .waitFor()
    assert.equal(await data(), null, 'local SQLite remains separate from cloud')
    const day = await local.evaluate(() => {
      const d = new Date()
      return [
        d.getFullYear(),
        String(d.getMonth() + 1).padStart(2, '0'),
        String(d.getDate()).padStart(2, '0'),
      ].join('-')
    })
    const batch = {
      day,
      items: [
        {
          title: '核对测试环境记录',
          summary: '整理测试用例并归档',
          mark: 'done',
          refs: ['a'.repeat(32)],
        },
        {
          title: '对接档案取件',
          mark: 'doing',
          summary: '已约好取件时间',
          refs: ['b'.repeat(32)],
        },
      ],
    }
    assert.deepEqual(
      await web.evaluate(() => Object.keys(window.tickroomInbox)),
      [
        'projectFiles',
        'onDeskRequest',
        'status',
        'remember',
        'open',
        'onToday',
        'listen',
      ],
    )
    assert.deepEqual(
      await local.evaluate(
        async () => (await window.tickroom.workDestinations()).value,
      ),
      [origin],
    )
    assert.equal(await web.evaluate(() => typeof window.tickroom), 'undefined')
    assert.equal(
      await web.evaluate(() => window.tickroomInbox.open('filesystem')),
      false,
    )
    assert.equal(await web.evaluate(() => typeof window.fileDesk), 'undefined')
    assert.equal(
      await web.evaluate(() =>
        window.tickroomInbox.projectFiles({
          kind: 'preview',
          file: 'from-web.md',
        }),
      ),
      false,
    )
    const deliver = (payload) =>
      local.evaluate(
        async ({ origin, payload }) =>
          window.tickroom.sendWork(origin, payload),
        { origin, payload },
      )
    assert.equal((await deliver({ ...batch, raw: 'do not send' })).ok, false)
    const receipt = await deliver(batch)
    assert.equal(receipt.ok, true, receipt.error)
    await web.locator('.workChoice').nth(1).waitFor()
    assert.equal(await web.locator('.workChoice').count(), 2)
    assert.equal(await web.locator('.workClip').count(), 0)
    // Definite rejection should unlock the original candidates for correction.
    // A later lost response must reuse the same operation and report version.
    const attempts = []
    const workspace = origin + '/api/workspace'
    const intercept = async (route) => {
      if (route.request().method() !== 'PATCH') return route.continue()
      attempts.push(route.request().postDataJSON())
      if (attempts.length === 1)
        return route.fulfill({ status: 413, json: { error: 'capacity' } })
      return route.continue()
    }
    await web.route(workspace, intercept)
    const save = web.getByRole('button', {
      name: '写入任务和日报',
      exact: true,
    })
    await save.click()
    await web
      .locator('.workCapture [role=alert]')
      .filter({ hasText: '容量' })
      .waitFor()
    await web.locator('.cloudBadge.ready').waitFor()
    await web.getByLabel('工作摘要 1').fill('整理测试用例')
    // Keep the normal HTTPS request, including the fixture's origin and
    // certificate checks. Drop only the first successful response in the UI.
    await web.evaluate(() => {
      const original = window.fetch
      window.fetch = async (input, init) => {
        const response = await original.call(window, input, init)
        if (
          init?.method === 'PATCH' &&
          new URL(response.url).pathname === '/api/workspace' &&
          response.ok
        ) {
          window.fetch = original
          throw new TypeError('Fixture: response lost after commit')
        }
        return response
      }
    })
    await save.click()
    await web.getByRole('button', { name: '重新确认保存结果' }).click()
    await web.locator('.workChoice').first().waitFor({ state: 'detached' })
    await web.locator('.cloudBadge.ready').waitFor()
    await web.unroute(workspace, intercept)
    assert.equal(attempts.length, 3)
    assert.notEqual(attempts[0].operation, attempts[1].operation)
    assert.deepEqual(attempts[1], attempts[2])
    console.log(
      'Journal: rejection unlocked the draft, lost receipt retried once without repeating the write',
    )
    await web
      .locator('.sidebar')
      .getByRole('button', { name: '复盘与档案', exact: true })
      .click()
    await web
      .getByText(/工作日报/)
      .first()
      .waitFor()
    await mobile.reload()
    await mobile.locator('.cloudBadge.ready').waitFor()
    await mobile.locator('.phoneDone').click()
    await mobile
      .getByRole('checkbox', { name: '重新打开 核对测试环境记录' })
      .waitFor()
    assert.equal((await deliver(batch)).ok, true)
    assert.equal(await web.getByLabel('选择工作 1').isDisabled(), true)
    await web.getByLabel('关闭弹窗', { exact: true }).click()
    assert.equal(
      await data(),
      null,
      'approved drafts were saved only in the cloud workspace',
    )
    await local.getByRole('button', { name: '关闭快捷操作' }).click()
    const blank = await data()
    assert.equal(blank?.tasks?.length || 0, 0)
    console.log('Journal UI: selecting a local task for handoff')
    await local.locator('.topWork').click()
    await local.getByRole('button', { name: '读取今日记录' }).click()
    await local.locator('.workClip input').check()
    await local.getByRole('button', { name: '按条整理' }).click()
    await local.locator('.workDestination').getByText('个人云').click()
    assert.equal(
      await local.getByRole('button', { name: '送到个人云确认' }).isDisabled(),
      true,
    )
    await local.getByLabel('选择工作 1').check()
    await local.getByRole('button', { name: '送到个人云确认' }).click()
    await local
      .locator('.workCapture [role=status]')
      .filter({ hasText: '已送到个人云窗口' })
      .waitFor()
    console.log('Journal UI: handoff acknowledged')
    await web.locator('.workChoice').waitFor()
    assert.deepEqual(
      await data(),
      blank,
      'handoff must not mutate the desktop workspace',
    )
    assert.equal(
      await web.getByLabel('任务名称 1').inputValue(),
      '整理取件记录',
    )
    const original = web.getByLabel('关联已有任务 1')
    const task = await original
      .locator('option')
      .filter({ hasText: '对接档案取件' })
      .getAttribute('value')
    assert.ok(task)
    await original.selectOption(task)
    console.log('Journal UI: attaching a draft to an existing work item')
    await web
      .getByRole('button', { name: '写入任务和日报', exact: true })
      .click()
    await web.locator('.cloudBadge.ready').waitFor()
    await web
      .locator('.archiveItem summary')
      .filter({ hasText: '第 2 稿' })
      .click()
    await web
      .locator('.archiveItem pre')
      .filter({ hasText: '已补充当日取件方式' })
      .waitFor()
    assert.deepEqual(
      await data(),
      blank,
      'handoff must not mutate the desktop workspace',
    )
    console.log(
      'Work summaries: explicit handoff, cloud confirmation, mobile readback and repeat protection passed',
    )
    assert.deepEqual(
      (
        await local.evaluate(
          async () => (await window.tickroom.feedback()).value,
        )
      ).items,
      [],
    )
    // Make a real cloud window the selected workspace. Stub native confirmation
    // and focus only on this hidden window in the disposable Electron profile.
    const allow = () =>
      local.evaluate(async () => window.tickroom.assistant('codex', true))
    assert.equal((await allow()).ok, true)
    const client = testAssistant(join(directory, 'isolated-desktop'), 'codex')
    try {
      await client.init()
      const localWeek = await client.call('get_weekly_report')
      assert.equal(localWeek.total, 0)
      await web
        .locator('.sidebar')
        .getByRole('button', { name: '系统设置', exact: true })
        .click()
      await app.evaluate(({ BrowserWindow, dialog }, origin) => {
        const win = BrowserWindow.getAllWindows().find(
          (w) => w.webContents.getURL() === origin + '/',
        )
        win.isFocused = () => true
        dialog.showMessageBox = async (_w, opts) => ({
          response: opts.title === '常用工作区' ? 0 : 1,
        })
      }, origin)
      await web.locator('.cloudDock').getByText('设为启动工作区').click()
      await web
        .locator('.cloudDock')
        .getByText(/这里是启动工作区/)
        .waitFor()
      const info = await local.evaluate(
        async () => (await window.tickroom.companion()).value,
      )
      assert.equal(info.home, origin)
      assert.deepEqual(info.clients, [])
      await client.call('get_today', {}, true)
      assert.equal((await allow()).ok, true)
      const cloudWeek = await client.call('get_weekly_report')
      assert.ok(JSON.stringify(cloudWeek).includes('核对测试环境记录'))
      const work = await client.call('propose_work', {
        title: '联调现场反馈',
        summary: '汇总当天联调进展',
        minutes: 21,
        mark: 'done',
      })
      assert.equal(work.status, 'pending')
      await web.getByRole('button', { name: '助手建议 1' }).click()
      await web.getByRole('button', { name: '确认执行' }).click()
      await web.locator('.assistantCard').waitFor({ state: 'detached' })
      await web.getByLabel('关闭弹窗', { exact: true }).click()
      await web.locator('.cloudBadge.ready').waitFor()
      assert.equal(
        (await client.call('get_proposal', { id: work.id })).status,
        'applied',
      )
      assert.deepEqual(await data(), blank)
      await mobile.reload()
      await mobile.locator('.cloudBadge.ready').waitFor()
      await mobile.locator('.phoneDone').click()
      await mobile
        .getByRole('checkbox', { name: '重新打开 联调现场反馈' })
        .waitFor()
      await mobile.locator('.endDay').getByText('补记', { exact: true }).click()
      await mobile.locator('[name=extraTitle]').fill('手机补记工作')
      assert.equal(
        await mobile
          .locator('.continuityForm')
          .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
        true,
      )
      if (process.env.TICKROOM_SCREENSHOTS)
        await mobile.screenshot({
          path: join(process.env.TICKROOM_SCREENSHOTS, 'mobile-extra.png'),
        })
      await mobile
        .getByRole('button', { name: '保存补记', exact: true })
        .click()
      await mobile.locator('.continuityForm').waitFor({ state: 'detached' })
      await mobile.locator('.cloudBadge.ready').waitFor()
      await web.reload()
      await web.locator('.cloudBadge.ready').waitFor()
      assert.ok(
        JSON.stringify(await client.call('get_weekly_report')).includes(
          '手机补记工作',
        ),
      )
      assert.equal(
        (await local.evaluate(async () => window.tickroom.useLocal())).ok,
        true,
      )
      await client.call('get_today', {}, true)
      assert.deepEqual(await data(), blank)
      console.log(
        'Cloud MCP: grant reset, scoped report, confirmed work, mobile readback and return to local passed',
      )
    } finally {
      client.close()
    }
    await mobile
      .locator('.mobileDock')
      .getByText('我的', { exact: true })
      .click()
    console.log(
      'Electron, mobile and web synchronized. Local SQLite, local feedback, file and IPC access are isolated.',
    )
  } catch (error) {
    console.error('Desktop sync assertion failed', error)
    for (const page of app.windows()) {
      const summary = await page
        .locator('.workCapture [role=alert],.workCapture [role=status]')
        .allTextContents()
        .catch(() => [])
      console.error('Test window status', summary)
    }
    // The temporary test profile is disposable. Avoid a native unsaved-draft prompt
    // obscuring the actual failing assertion during automated teardown.
    await app
      .evaluate(({ BrowserWindow }) => {
        for (const window of BrowserWindow.getAllWindows()) window.destroy()
      })
      .catch(() => {})
    throw error
  } finally {
    await app.close()
  }
}
