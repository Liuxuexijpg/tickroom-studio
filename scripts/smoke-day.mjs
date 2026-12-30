import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { _electron } from 'playwright-core'
import executablePath from 'electron'
import { blankWorkspace } from '../src/domain/seed.ts'
import { dateKey, offsetDate } from '../src/domain/dates.ts'

const profile = mkdtempSync(join(tmpdir(), 'tickroom-day-'))
const today = dateKey()
const data = blankWorkspace()
data.tasks = ['先核对附件', '检查签收', '提交验收报告'].map((title, i) => ({
  id: 'task-' + i,
  title,
  area: 'work',
  source: 'work',
  priority: 'high',
  due: today,
  done: false,
  status: 'todo',
}))
let app
const errors = []
try {
  app = await _electron.launch({
    executablePath,
    args: ['.', '--disable-gpu', '--disable-renderer-backgrounding'],
    env: { ...process.env, TICKROOM_TEST_PROFILE: profile },
    timeout: 90000,
  })
  const page = await app.firstWindow({ timeout: 30000 })
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(12000)
  const click = (name) =>
    page.getByRole('button', { name, exact: true }).first().click()
  const saved = () => page.evaluate(() => window.tickroom.load().value.data)
  const snap = async (name, sub = false) => {
    if (!process.env.TICKROOM_SCREENSHOTS) return
    await page.waitForTimeout(240)
    const png = await app.evaluate(async ({ BrowserWindow }, sub) => {
      const w = BrowserWindow.getAllWindows().find((w) =>
        sub
          ? w.webContents.getURL().endsWith('dock.html')
          : w.webContents.getURL() === 'tickroom://app/',
      )
      return (
        await w.webContents.capturePage(undefined, {
          stayHidden: true,
          stayAwake: true,
        })
      )
        .toPNG()
        .toString('base64')
    }, sub)
    writeFileSync(
      join(process.env.TICKROOM_SCREENSHOTS, 'v19-' + name + '.png'),
      Buffer.from(png, 'base64'),
    )
  }
  await page.locator('.studio').first().waitFor()
  assert.equal(
    await page.evaluate(
      async () => (await window.tickroom.info()).value.profileDirectory,
    ),
    profile,
  )
  assert.equal(
    (await page.evaluate((data) => window.tickroom.save(0, data), data)).ok,
    true,
  )
  await page.reload()
  await click('只看此刻')
  await page.locator('.nowFocus').waitFor()
  assert.equal(await page.locator('.right').count(), 0)
  await snap('compact')
  await page.getByLabel('随手记待办').fill('给客户补发测试清单')
  await click('收下')
  assert.equal(Object.keys((await saved()).inbox).length, 1)
  await click('完整工作室')
  await page.locator('.dayMenu button').first().click()
  await click('转任务')
  await click('取消')
  assert.equal(Object.keys((await saved()).inbox).length, 1)
  await page.locator('.dayMenu button').first().click()
  await click('转任务')
  await page.locator('[name=plannedFor]').fill(today)
  await page.locator('[name=plannedTime]').fill('09:45')
  await page.locator('[name=due]').fill(offsetDate(3))
  await click('保存')
  assert.equal(Object.keys((await saved()).inbox).length, 0)
  await click('收工')
  await page.getByLabel('收工安排 检查签收').selectOption('tomorrow')
  await page.getByLabel('收工安排 提交验收报告').selectOption('complete')
  await click('用今天的记录补空白')
  await snap('closing')
  await click('确认收工')
  await page.locator('dialog[open]').waitFor({ state: 'hidden' })
  const result = await saved()
  assert.equal(result.tasks[1].plannedFor, offsetDate(1))
  assert.equal(result.tasks[1].due, today)
  assert.equal(result.tasks[2].done, true)
  assert.equal(result.reviews[today].next, '检查签收')
  const popup = app.waitForEvent('window')
  await page.evaluate(() => window.tickroom.widget(true))
  const widget = await popup
  const event = app.waitForEvent('window')
  await widget.locator('[data-act=quickDesk]').click()
  const dock = await event
  dock.setDefaultTimeout(9000)
  dock.on('pageerror', (e) => errors.push(e.message))
  await dock.locator('#show').waitFor()
  assert.equal(await dock.evaluate(() => typeof window.tickroom), 'undefined')
  assert.ok(!(await dock.locator('body').innerText()).includes('先核对附件'))
  await dock.locator('#show').click()
  await dock.locator('.row').first().waitFor()
  await snap('tray', true)
  const target = dock.locator('.row').filter({ hasText: '先核对附件' })
  await target.getByText('专注', { exact: true }).click()
  await target.getByText('暂停', { exact: true }).waitFor()
  assert.equal((await saved()).timer.taskId, 'task-0')
  await target.getByText('暂停', { exact: true }).click()
  await target.getByText('继续', { exact: true }).waitFor()
  await target.locator('.check').click()
  await target.waitFor({ state: 'hidden' })
  assert.equal((await saved()).tasks[0].done, true)
  await dock.locator('#jot').fill('临时收件')
  await dock.locator('#jot').press('Enter')
  await dock.getByText('收件箱 1', { exact: true }).waitFor()
  assert.ok(
    Object.values((await saved()).inbox).some((i) => i.text === '临时收件'),
  )
  await dock.locator('[data-page=learn]').click()
  await page.locator('.exerciseOptions').waitFor()
  assert.deepEqual(errors, [])
  console.log(
    'Today mode, inbox cancellation, scheduling, closeout, private tray, task, timer, jot, and study passed',
  )
} finally {
  await app?.close()
  rmSync(profile, { recursive: true, force: true, maxRetries: 4 })
}
