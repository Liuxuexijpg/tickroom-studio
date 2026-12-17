// Starts disposable HTTPS and PostgreSQL fixtures. No connection to a real account or server.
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
  app = await createApp({
    db,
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
        fullPage: true,
      })
    assert.ok(extra <= 1, name + ' overflow ' + extra)
  }
  async function task(page, title, area = 'life') {
    await page.locator('.quickAdd').click()
    await page.locator('input[name=title]').fill(title)
    await page.locator('select[name=source]').selectOption(area)
    await page.locator('form button[type=submit]').last().click()
    await page.locator('.dialogBody').waitFor({ state: 'hidden' })
    await page.locator('.cloudBadge.ready').waitFor()
  }
  const phone = await testPage(devices['iPhone 13'], true)
  await snapshot(phone, 'cloud-empty')
  await task(phone, '整理书桌')
  await task(phone, '准备项目验收清单', 'work')
  const android = await testPage(devices['Pixel 7'])
  await android.getByText('整理书桌', { exact: true }).waitFor()
  await task(android, '听力精练 30 分钟', 'study')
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
  const desktop = await testPage({ viewport: { width: 1440, height: 920 } })
  await desktop.getByRole('button', { name: '任务清单', exact: true }).click()
  await desktop.getByText('听力精练 30 分钟', { exact: true }).first().waitFor()
  await snapshot(desktop, 'cloud-pc')
  await android.setViewportSize({ width: 360, height: 800 })
  for (const name of ['日程', '项目', '我的']) {
    await android
      .locator('.mobileDock')
      .getByText(name, { exact: true })
      .click()
    await snapshot(android, 'cloud-' + name)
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
