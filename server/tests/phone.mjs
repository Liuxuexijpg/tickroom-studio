// Starts disposable HTTPS and PostgreSQL fixtures. No connection to a real account or server.
import { fixtureVault, obsidian } from './obsidian.mjs'
import { fixtureAI, improvements } from './improvements.mjs'
import { features } from './features.mjs'
import { chromium, devices } from 'playwright-core'
import { PGlite } from '@electric-sql/pglite'
import { createHash, X509Certificate, randomUUID } from 'node:crypto'
import {
  mkdtempSync,
  writeFileSync,
  readFileSync,
  rmSync,
  existsSync,
} from 'node:fs'
import { createServer } from 'node:https'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { offline } from './offline.mjs'
import assert from 'node:assert/strict'
import { createApp } from '../src/app.ts'
import { digest } from '../src/auth.ts'
const directory = mkdtempSync(join(tmpdir(), 'tickroom-pwa-'))
const cert = join(directory, 'cert.pem'),
  key = join(directory, 'key.pem')
const db = new PGlite()
let server, browser, app
const issues = []
try {
  const cfg = join(directory, 'openssl.cnf')
  writeFileSync(cfg, '[req]\ndistinguished_name = data\n[data]\n')
  execFileSync(
    'openssl',
    [
      'req',
      '-config',
      cfg,
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-keyout',
      key,
      '-out',
      cert,
      '-days',
      '1',
      '-subj',
      '/CN=localhost',
      '-addext',
      'subjectAltName=IP:127.0.0.1',
    ],
    { stdio: 'pipe' },
  )
  server = createServer(
    { key: readFileSync(key), cert: readFileSync(cert) },
    (req, res) => app.server.emit('request', req, res),
  )
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'https://127.0.0.1:' + server.address().port
  const code = randomUUID(),
    secret = randomUUID()
  const vault = fixtureVault(directory)
  app = await createApp({
    obsidian: vault,
    db,
    ai: fixtureAI,
    origin,
    root: resolve('../dist'),
    activationHash: digest(code),
    expires: Date.now() + 60000,
  })
  await app.ready()
  const executablePath =
    process.env.CHROME ||
    [
      'C:/Program Files/Google/Chrome/Application/chrome.exe',
      '/usr/bin/chromium',
      '/usr/bin/google-chrome',
    ].find((f) => existsSync(f))
  const publicKey = new X509Certificate(readFileSync(cert)).publicKey.export({
    format: 'der',
    type: 'spki',
  })
  const spki = createHash('sha256').update(publicKey).digest('base64')
  browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ['--ignore-certificate-errors-spki-list=' + spki],
  })
  async function testPage(options, first = false) {
    const p = await browser.newPage({
      ...options,
      deviceScaleFactor: 1,
      timezoneId: 'Asia/Shanghai',
    })
    p.on('pageerror', (e) => issues.push(e.message))
    p.setDefaultTimeout(8000)
    await p.route('**/*', (r) =>
      r
        .request()
        .url()
        .startsWith(origin + '/')
        ? r.continue()
        : r.abort(),
    )
    await p.goto(origin + (first ? '/#activate=' + code : '/'))
    await p.locator('[name=username]').fill('tester')
    await p.locator('[name=password]').fill(secret)
    if (first) {
      assert.equal(p.url(), origin + '/')
      await p.locator('[autocomplete=new-password]').last().fill(secret)
    }
    await p.locator('.cloudLogin button[type=submit]').click()
    await p.locator('.cloudBadge.ready').waitFor()
    assert.equal(
      await p.evaluate(() => localStorage.getItem('tickroom.workspace.v1')),
      null,
    )
    return p
  }
  async function snapshot(page, name) {
    const extra = await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    )
    if (process.env.SCREEN_DIR)
      await page.screenshot({
        path: join(process.env.SCREEN_DIR, name + '.png'),
        fullPage:
          page.viewportSize().width > 760 &&
          !(await page.locator('dialog[open]').count()),
        animations: 'disabled',
      })
    assert.ok(extra <= 1, name + ' overflow ' + extra)
  }
  async function task(page, title, area = 'life') {
    await page.locator('.quickAdd').click()
    await page.locator('textarea[name=title]').fill(title)
    await page.locator('select[name=source]').selectOption(area)
    await page.locator('form button[type=submit]').last().click()
    await page.locator('.dialogBody').waitFor({ state: 'hidden' })
    await page.locator('.cloudBadge.ready').waitFor()
  }
  const phone = await testPage(devices['iPhone 13'], true)
  await snapshot(phone, 'cloud-empty')
  const shortcuts = await phone.evaluate(
    async () => (await (await fetch('/manifest.webmanifest')).json()).shortcuts,
  )
  assert.deepEqual(
    shortcuts.map((x) => x.url),
    ['/#note', '/#task', '/#plan', '/#learn'],
  )
  for (const [hash, field] of [
    ['note', '[name=insightText]'],
    ['task', '[name=title]'],
  ]) {
    await phone.goto(origin + '/#' + hash)
    await phone.locator('dialog[open] ' + field).waitFor()
    assert.equal(phone.url(), origin + '/')
    await phone.getByRole('button', { name: '关闭弹窗', exact: true }).click()
  }
  const week = phone.locator('.phoneWeek button')
  const selected = week.last()
  await selected.click()
  const expected = await selected.getAttribute('aria-label')
  for (const opener of [
    phone
      .locator('.todayGroup')
      .first()
      .getByRole('button', { name: '添加', exact: true }),
    phone.locator('.quickAdd'),
  ]) {
    await opener.click()
    const editor = phone.locator('dialog[open] .quickTask')
    assert.equal(await editor.locator('[name=due]').inputValue(), expected)
    assert.equal(await editor.locator('.taskExtras').isVisible(), false)
    await phone.getByRole('button', { name: '关闭弹窗', exact: true }).click()
  }
  await phone.locator('.phoneWeek .isToday').click()
  await task(phone, '整理书桌')
  await task(phone, '准备项目验收清单', 'work')
  const android = await testPage(devices['Pixel 7'])
  await android.getByText('整理书桌', { exact: true }).waitFor()
  await android.locator('.dayMenu .modeSwap').click()
  await android.locator('.nowDesk').waitFor()
  await android.getByLabel('随手记待办').fill('明天取件')
  await android.locator('.dayCapture button').click()
  await android.locator('.dayMenu b').waitFor()
  await android.locator('.cloudBadge.ready').waitFor()
  await snapshot(android, 'v19-phone')
  await phone.bringToFront()
  await phone.reload()
  await phone.locator('.nowDesk .dayMenu b').click()
  await phone.getByText('明天取件', { exact: true }).waitFor()
  await phone.getByLabel('移除收件').click()
  await phone.getByText('确认移除', { exact: true }).click()
  await phone.getByText('收件箱已清空').waitFor()
  await phone.getByRole('button', { name: '关闭弹窗', exact: true }).click()
  await phone.locator('.nowDesk .modeSwap').click()
  await phone.locator('.phoneWeek').waitFor()
  await phone.locator('.cloudBadge.ready').waitFor()
  await android.bringToFront()
  await android.reload()
  await android.locator('.phoneWeek').waitFor()
  await task(android, '听力精练 30 分钟', 'study')
  await android.locator('.toast').waitFor({ state: 'hidden' })
  await snapshot(android, 'cloud-android')
  await phone.bringToFront()
  await phone
    .getByText('听力精练 30 分钟', { exact: true })
    .waitFor({ timeout: 11500 })
  await snapshot(phone, 'cloud-iphone')
  await phone.getByRole('checkbox', { name: '完成 整理书桌' }).click()
  await phone.locator('.cloudBadge.ready').waitFor()
  await android.bringToFront()
  await android.reload()
  await android.locator('.cloudBadge.ready').waitFor()
  assert.equal(await android.locator('[aria-label="完成 整理书桌"]').count(), 0)
  await android.getByText('已完成 1', { exact: true }).waitFor()
  await android.locator('.phoneDone').click()
  const reopened = android.getByRole('checkbox', { name: '重新打开 整理书桌' })
  assert.equal(await reopened.isChecked(), true)
  await snapshot(android, 'agenda-mobile-done')
  await android.locator('.phoneDone').click()
  const desktop = await testPage({ viewport: { width: 1440, height: 920 } })
  await desktop.getByRole('button', { name: '任务清单', exact: true }).click()
  await desktop.getByText('听力精练 30 分钟', { exact: true }).first().waitFor()
  await snapshot(desktop, 'cloud-pc')
  // All mutations below use only the disposable test owner.
  const saved = async (page) => page.locator('.cloudBadge.ready').waitFor()
  const nav = async (name) =>
    desktop
      .locator('.app > .sidebar')
      .getByRole('button', { name, exact: true })
      .click()
  await nav('总日程')
  await desktop
    .locator('.agendaStatus')
    .getByText(/已完成/)
    .first()
    .click()
  await desktop
    .locator('.dayItem.isCompleted')
    .filter({ hasText: '整理书桌' })
    .waitFor()
  assert.equal(await desktop.locator('.agendaRow').count(), 1)
  await snapshot(desktop, 'agenda-completed')
  await desktop.getByRole('checkbox', { name: '重新打开 整理书桌' }).click()
  await saved(desktop)
  assert.equal(await desktop.locator('.agendaRow').count(), 0)
  await desktop.locator('.agendaStatus').getByText(/待办/).first().click()
  await desktop.getByRole('checkbox', { name: '完成 整理书桌' }).click()
  await saved(desktop)
  await nav('任务清单')
  const row = desktop
    .locator('.inboxRow')
    .filter({ hasText: '准备项目验收清单' })
  await row.locator('.inboxStatus select').selectOption('doing')
  await saved(desktop)
  assert.equal(await desktop.locator('dialog[open]').count(), 0)
  await row.locator('.taskFocus').click()
  await saved(desktop)
  assert.equal(await desktop.locator('dialog[open]').count(), 0)
  await row.locator('.inboxTitle').click({ position: { x: 435, y: 12 } })
  const editor = desktop.locator('dialog[open] [name=title]')
  assert.equal(await editor.inputValue(), '准备项目验收清单')
  await editor.fill('核对项目验收清单')
  await desktop.locator('.dialogHead .deleteTask').click()
  await desktop
    .locator('.deletePrompt')
    .getByText(/本轮专注/)
    .waitFor()
  await desktop.keyboard.press('Escape')
  assert.equal(await editor.inputValue(), '核对项目验收清单')
  await desktop.getByRole('button', { name: '保存', exact: true }).click()
  await saved(desktop)
  const renamed = desktop
    .locator('.inboxRow')
    .filter({ hasText: '核对项目验收清单' })
  await renamed.locator('.deleteTask').click()
  await desktop.locator('.deletePrompt .danger').click()
  await saved(desktop)
  assert.equal(await renamed.count(), 0)
  assert.equal(await desktop.locator('.focuspill').count(), 0)
  await desktop.getByRole('button', { name: '撤销', exact: true }).click()
  await saved(desktop)
  assert.equal(await renamed.count(), 1)
  assert.equal(await desktop.locator('.focuspill').count(), 0)
  await renamed.locator('.taskTags').click()
  await desktop.locator('.dialogHead .deleteTask').click()
  await desktop.locator('.deletePrompt .danger').click()
  await saved(desktop)
  await desktop.locator('.portfolioFilters').getByText('已完成').click()
  await desktop.locator('.inboxRow.finished .deleteTask').click()
  await desktop.locator('.deletePrompt .danger').click()
  await saved(desktop)
  await phone.bringToFront()
  await phone.reload()
  await saved(phone)
  assert.equal(
    await phone.locator('.agendaRow').filter({ hasText: '验收清单' }).count(),
    0,
  )
  await phone
    .locator('.agendaRow')
    .filter({ hasText: '听力精练' })
    .locator('.agendaDue')
    .click()
  await phone.locator('.dialogHead .deleteTask').click()
  await snapshot(phone, 'cloud-delete')
  await phone.locator('.deletePrompt .danger').click()
  await saved(phone)
  await desktop.bringToFront()
  await desktop.reload()
  await saved(desktop)
  const snapshotData = async (page) =>
    page.evaluate(
      async () => (await (await fetch('/api/workspace')).json()).data,
    )
  assert.equal((await snapshotData(desktop)).tasks.length, 0)
  let demoWrites = 0
  desktop.on('request', (req) => {
    if (req.method() === 'PATCH') demoWrites++
  })
  await nav('项目管理')
  await desktop.locator('.exampleEntry').click()
  assert.equal(await desktop.locator('.phaseGroup').count(), 13)
  assert.equal(await desktop.locator('.gateCard').count(), 11)
  await snapshot(desktop, 'cloud-delivery')
  await desktop.locator('.phaseGroup.current .phaseBar').click()
  const dateInput = desktop.getByLabel('阶段结束日')
  const initial = await dateInput.inputValue()
  const later = new Date(Date.parse(initial) + 86400000)
    .toISOString()
    .slice(0, 10)
  await dateInput.fill(later)
  await desktop.getByText('保存排期').click()
  assert.ok(
    (
      await desktop
        .locator('.phaseGroup.current .phaseName')
        .getAttribute('title')
    ).includes(later),
  )
  await desktop.locator('.gateMark.revision').click()
  assert.equal(await editor.inputValue(), '联调复验')
  await desktop.keyboard.press('Escape')
  for (const scale of ['按周', '按月', '全周期']) {
    await desktop.getByRole('button', { name: scale, exact: true }).click()
    assert.ok(
      await desktop.locator('.phaseGroup.current .phaseBar').isVisible(),
    )
  }
  await desktop.locator('.phaseGroup.current .phaseCount').click()
  await desktop
    .locator('.phaseTasks .taskLine')
    .first()
    .locator('small')
    .click()
  await desktop.locator('.dialogHead .deleteTask').click()
  await desktop.locator('.deletePrompt .danger').click()
  assert.equal(await desktop.locator('.phaseTasks .taskLine').count(), 6)
  await nav('项目管理')
  await desktop.locator('.portfolioName').click()
  await desktop.locator('.detailSwitcher').getByText('任务').click()
  await desktop.locator('.drawer .taskLine button').first().click()
  await desktop.locator('.dialogHead .deleteTask').click()
  await desktop.locator('.deletePrompt .danger').click()
  await desktop.getByLabel('关闭详情').click()
  await android.bringToFront()
  await android.reload()
  await saved(android)
  await task(android, '领取资料')
  await desktop.bringToFront()
  // Ask the client to poll while it is still viewing the demo.
  const poll = desktop.waitForResponse((r) =>
    r.url().includes('/api/workspace?after='),
  )
  await desktop.evaluate(() => window.dispatchEvent(new Event('online')))
  await poll
  await desktop.locator('.demoBar button').click()
  await nav('任务清单')
  await desktop.getByText('领取资料', { exact: true }).waitFor()
  assert.equal(await desktop.locator('.inboxRow').count(), 1)
  assert.equal(demoWrites, 0)
  const personal = await snapshotData(desktop)
  assert.equal(personal.projects.length, 0)
  assert.equal(personal.tasks.length, 1)
  await android.setViewportSize({ width: 360, height: 800 })
  for (const name of ['日程', '项目', '我的']) {
    await android
      .locator('.mobileDock')
      .getByText(name, { exact: true })
      .click()
    await snapshot(android, 'cloud-' + name)
    if (name === '项目') {
      await android.locator('.exampleEntry').click()
      await snapshot(android, 'cloud-mobile-timeline')
      await android.getByLabel('打开导航').click()
      await android
        .locator('.mobileNav')
        .getByRole('button', { name: '任务清单', exact: true })
        .click()
      await snapshot(android, 'cloud-mobile-list')
      await android.locator('.inboxRow').first().locator('.inboxDate').click()
      await android.locator('.dialogHead .deleteTask').click()
      await android.locator('.deletePrompt .danger').click()
      await android.locator('.demoBar button').click()
      assert.equal((await snapshotData(android)).tasks.length, 1)
    }
  }
  await features({
    desktop,
    android,
    origin,
    browser,
    snapshot,
    issues,
    devices,
  })
  await improvements({ desktop, android, snapshot })
  await obsidian({ desktop, android, snapshot, vault })
  await offline({ desktop, android, snapshot, secret, vault })
  if (process.argv.includes('--desktop')) {
    const { desktopSync } = await import('./desktop-sync.mjs')
    await desktopSync({ directory, origin, spki, secret, mobile: android })
  }
  await android.getByRole('button', { name: '退出其他设备' }).evaluate((el) => {
    window.confirm = () => true
    el.click()
  })
  await android.getByText('其他设备已退出。').waitFor()
  await phone.reload()
  await phone.locator('[name=username]').waitFor()
  await snapshot(phone, 'cloud-login')
  const manifest = await phone.evaluate(async () =>
    (await fetch(document.querySelector('link[rel=manifest]').href)).json(),
  )
  assert.deepEqual(
    manifest.icons.map((i) => i.sizes),
    ['192x192', '512x512'],
  )
  await phone.evaluate(async () => {
    await navigator.serviceWorker.register('/sw.js')
  })
  await phone.waitForFunction(
    () => !!navigator.serviceWorker.controller,
    null,
    { timeout: 6000 },
  )
  assert.deepEqual(issues, [])
  console.log(
    'Passed iPhone and Android viewport simulation, real TLS loopback, login, save, polling, completion, desktop, revocation, manifest, service worker.',
  )
} finally {
  await browser?.close()
  await app?.close()
  server?.closeAllConnections()
  server?.close()
  await db.close()
  rmSync(directory, { recursive: true, force: true })
}
