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
    await local.locator('.localWelcome').waitFor()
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
    assert.deepEqual(
      (
        await local.evaluate(
          async () => (await window.tickroom.feedback()).value,
        )
      ).items,
      [],
    )
    await mobile
      .locator('.mobileDock')
      .getByText('我的', { exact: true })
      .click()
    console.log(
      'Electron, mobile and web synchronized. Local SQLite, local feedback, file and IPC access are isolated.',
    )
  } finally {
    await app.close()
  }
}
