import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { _electron } from 'playwright-core'
import executablePath from 'electron'
import { blankWorkspace } from '../src/domain/seed.ts'

const profile = mkdtempSync(join(tmpdir(), 'tickroom-idle-'))
const data = blankWorkspace()
data.timer = {
  ...data.timer,
  source: 'work',
  minutes: 25,
  remaining: 1500,
  phase: 'running',
  started: Date.now() - 12 * 60000,
}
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
      join(process.env.TICKROOM_SCREENSHOTS, 'v22-' + name + '.png'),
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

  await page.locator('.studio').first().waitFor()
  const idle = page.locator('.idleReview')
  // Simulate system signals inside the isolated Electron process. Do not lock the machine.
  const lock = () =>
    app.evaluate(({ powerMonitor }) => {
      const now = Date.now
      try {
        Date.now = () => now() - 7 * 60000
        powerMonitor.emit('lock-screen')
      } finally {
        Date.now = now
      }
      powerMonitor.emit('unlock-screen')
    })
  const preference = async (v) =>
    assert.ok(
      (
        await page.evaluate(
          (v) => window.tickroom.preference('reviewIdle', v),
          v,
        )
      ).ok,
    )
  await lock()
  await page.waitForTimeout(260)
  assert.equal(await idle.count(), 0)
  await preference(true)
  await lock()
  await idle.waitFor()
  await snap('idle')
  await idle.getByText('保留用时').click()
  await idle.waitFor({ state: 'hidden' })
  assert.equal((await saved()).timer.phase, 'running')
  await lock()
  await idle.getByText('扣除空闲').click()
  await idle.waitFor({ state: 'hidden' })
  const w = await saved()
  assert.equal(w.timer.phase, 'paused')
  const total = w.sessions.reduce((sum, s) => sum + (s.end - s.start) / 1000, 0)
  assert.ok(total >= 299 && total <= 345, 'actual focused seconds ' + total)
  assert.ok(Math.abs(total + w.timer.remaining - 1500) <= 2)
  await page.reload()
  await page.locator('.studio').first().waitFor()
  assert.deepEqual((await saved()).timer, w.timer)
  await preference(false)
  assert.deepEqual(errors, [])
  console.log(
    'Idle detection opt-in, keep time, subtract overlap, pause and persist passed',
  )
} finally {
  await app?.close()
  rmSync(profile, { recursive: true, force: true, maxRetries: 4 })
}
