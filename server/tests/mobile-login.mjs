import { fixtureVault } from './obsidian.mjs'
// Starts disposable HTTPS and PostgreSQL fixtures. No connection to a real account or server.
import { webkit, chromium, devices } from 'playwright-core'
import { PGlite } from '@electric-sql/pglite'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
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
const issues = [],
  posts = []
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
    (req, res) => {
      if (req.method !== 'GET')
        res.on('finish', () =>
          posts.push([
            req.url,
            req.headers.origin,
            req.headers['sec-fetch-site'],
            res.statusCode,
          ]),
        )
      app.server.emit('request', req, res)
    },
  )
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'https://127.0.0.1:' + server.address().port

  const code = randomUUID()
  app = await createApp({
    obsidian: fixtureVault(directory),
    db,
    origin,
    root: resolve('../dist'),
    activationHash: digest(code),
    expires: Date.now() + 60000,
  })
  await app.ready()
  const setup = async (url, payload, cookie = '', method = 'POST') => {
    const response = await app.inject({
      method,
      url: '/api/' + url,
      headers: {
        host: new URL(origin).host,
        origin,
        'content-type': 'application/json',
        'x-tickroom': '1',
        cookie,
      },
      payload,
    })
    assert.equal(response.statusCode, 200)
    return response
  }
  const owner = { name: 'owner', password: randomUUID() }
  const member = { name: 'member', password: randomUUID() }
  const cookie = String(
    (await setup('login', { ...owner, code })).headers['set-cookie'],
  ).split(';')[0]
  await setup(
    'family',
    { kind: 'create', name: '测试家庭', alias: '甲' },
    cookie,
    'PATCH',
  )
  const invite = (await setup('family/invite', {}, cookie)).json()
  await setup('family/join', { ...member, alias: '乙', code: invite.code })
  for (const engine of ['webkit', 'chromium']) {
    browser =
      engine === 'webkit'
        ? await webkit.launch({ timeout: 90000 })
        : await chromium.launch({
            executablePath:
              process.env.CHROME ||
              (process.platform === 'win32'
                ? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
                : '/usr/bin/chromium'),
          })
    for (const user of [member, owner]) {
      const page = await browser.newPage({
        ...devices[engine === 'webkit' ? 'iPhone 13' : 'Pixel 7'],
        ignoreHTTPSErrors: true,
        deviceScaleFactor: 1,
      })
      page.setDefaultTimeout(30000)
      console.log(engine, user.name, 'opening mobile sign-in')
      page.on('requestfailed', (req) => {
        if (req.url().includes('/api/'))
          console.error(
            engine,
            req.method(),
            new URL(req.url()).pathname,
            req.failure()?.errorText,
          )
      })
      page.on('pageerror', (e) => {
        console.error('Page error', e.message)
        issues.push(e.message)
      })
      await page.goto(origin + '/')
      await page.locator('[name=username]').fill(user.name)
      await page.locator('[name=password]').fill(user.password)
      assert.equal(await page.locator('[name=activation]').count(), 0)
      const signIn = page.waitForResponse(
        (res) =>
          res.url() === origin + '/api/login' &&
          res.request().method() === 'POST',
      )
      await page.locator('.cloudLogin button[type=submit]').click()
      const submitted = await signIn
      console.log(engine, user.name, 'login response', submitted.status())
      assert.equal(submitted.status(), 200)
      await page
        .locator('.cloudBadge.ready, .cloudLogin [role=alert]')
        .first()
        .waitFor()
      console.log(
        engine,
        user.name,
        posts.at(-1),
        await page.locator('.cloudLogin [role=alert]').allTextContents(),
      )
      if (await page.locator('.cloudBadge.ready').count()) {
        await page
          .locator('.mobileDock')
          .getByText('我的', { exact: true })
          .click()
        await page
          .getByRole('button', { name: '家庭空间', exact: true })
          .first()
          .click()
        await page.getByText('任务分工', { exact: true }).waitFor()
        assert.deepEqual(posts.at(-1)?.slice(0, 2), ['/api/login', origin])
        await page.getByRole('button', { name: '＋ 共享事项' }).click()
        await page
          .locator('[name=familyTitle]')
          .fill('手机录入 ' + engine + ' ' + user.name)
        const written = page.waitForResponse(
          (res) =>
            res.url() === origin + '/api/family' &&
            res.request().method() === 'PATCH',
        )
        await page
          .getByRole('button', { name: '保存到家庭', exact: true })
          .click()
        assert.equal((await written).status(), 200)
        await page.locator('.familyForm').waitFor({ state: 'hidden' })
        await page
          .getByText('手机录入 ' + engine + ' ' + user.name, { exact: true })
          .waitFor()
        assert.deepEqual(posts.at(-1)?.slice(0, 2), ['/api/family', origin])
        console.log(engine, user.name, 'family write', posts.at(-1))
        const click = (scope, name) =>
          scope.getByRole('button', { name, exact: true }).first().click()
        await click(page.locator('.mobileDock'), '今天')
        await page.locator('.quickWrite').click()
        const modal = page.locator('dialog[open].modal')
        if (user === owner) {
          const checkbox = modal.locator('[name=syncInsight]')
          await checkbox.waitFor()
          assert.ok(await checkbox.isChecked())
          await modal.locator('[name=insightText]').fill(engine + ' 的随手记')
          await modal
            .locator('[name=insightReflection]')
            .fill('只有机主可以写入')
          await click(modal, '保存随手记')
          await page.getByText(/已存入灵感库 · 已写入 Obsidian/).waitFor()
        } else {
          assert.equal(await modal.locator('[name=syncInsight]').count(), 0)
          await page.getByLabel('关闭弹窗', { exact: true }).click()
        }
        await page.getByLabel('打开导航').click()
        await click(page.locator('.mobileNav'), '知识库')
        await click(page.locator('.libraryTabs'), 'Obsidian')
        if (user === owner) {
          const panel = page.locator('.serverLibrary')
          await panel.getByText('全部展开').click()
          await panel
            .locator('.libraryList button')
            .filter({ hasText: '思考的习惯' })
            .click()
          await panel.locator('.noteProse .mdLink').waitFor()
          assert.equal(await panel.locator('.noteProse img').count(), 0)
          assert.deepEqual(posts.at(-1)?.slice(0, 2), [
            '/api/obsidian/read',
            origin,
          ])
          await click(panel, '目录')
          await panel
            .locator('.libraryList button')
            .filter({ hasText: engine + ' 的随手记' })
            .click()
          await panel
            .locator('.noteProse')
            .getByText('只有机主可以写入')
            .waitFor()
        } else {
          await page.locator('.vaultPanel').waitFor()
          assert.equal(await page.locator('.serverLibrary').count(), 0)
        }
        console.log(engine, user.name, 'vault visibility OK')
      } else issues.push('Login failed ' + engine + ' ' + user.name)
      await page.close()
    }
    await browser.close()
  }
  assert.deepEqual(issues, [])
  console.log('Mobile account logins passed')
} finally {
  await browser?.close()
  await app?.close()
  server?.closeAllConnections()
  server?.close()
  await db.close()
  rmSync(directory, { recursive: true, force: true })
}
