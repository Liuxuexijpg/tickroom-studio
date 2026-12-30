import assert from 'node:assert/strict'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { _electron } from 'playwright-core'
import executablePath from 'electron'
import { deliveryExample } from '../src/domain/deliveryExample.ts'
import { sampleMaterials } from '../tests/fixtures/materials.ts'
const data = deliveryExample()
const profile = mkdtempSync(join(tmpdir(), 'tickroom-files-'))
const folder = join(profile, '示例文件夹')
mkdirSync(folder)
sampleMaterials(folder)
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
          ? w.webContents.getURL().endsWith('shelf.html')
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
      join(process.env.TICKROOM_SCREENSHOTS, 'v21-' + name + '.png'),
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
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
    dialog.showMessageBox = async () => ({ response: 1 })
  }, folder)
  await page
    .locator('.sidebar')
    .getByRole('button', { name: '项目管理', exact: true })
    .click()
  await page.locator('.portfolioName').first().click()
  await click('资料')
  await page.locator('.fileRecord').first().waitFor()
  const event = app.waitForEvent('window', { timeout: 13000 })
  await click('打开资料中心')
  const shelf = await event
  shelf.setDefaultTimeout(10000)
  shelf.on('pageerror', (e) => errors.push(e.message))
  shelf.on('console', (msg) => {
    if (msg.type() === 'error') console.error(msg.text().slice(0, 170))
  })
  try {
    await shelf
      .locator('#project')
      .getByText('星港仓储协同平台')
      .or(shelf.locator('h1'))
      .first()
      .waitFor()
    await shelf.getByText('请选择一个具体项目文件夹。').waitFor()
    assert.equal(
      await shelf.evaluate(() => typeof window.tickroom),
      'undefined',
    )
    assert.equal(await page.evaluate(() => typeof window.fileDesk), 'undefined')
    const deny = await shelf.evaluate(() =>
      window.fileDesk.send({ kind: 'preview', key: 'abc', file: 'arbitrary' }),
    )
    assert.ok(deny.error)
    await shelf.locator('#browse').click()
    await shelf.getByText('6 项', { exact: true }).waitFor()
    const select = async (name) => {
      await shelf.locator('#files button').filter({ hasText: name }).click()
    }
    for (const [name, expected] of [
      ['联调说明', '数量核对'],
      ['验收条件', '17'],
      ['联调复盘', '复盘下一步'],
    ]) {
      await select(name)
      await shelf
        .locator('#preview pre')
        .filter({ hasText: expected })
        .waitFor()
    }
    await select('样单')
    await shelf.waitForFunction(
      () => document.querySelector('#preview img')?.naturalWidth === 1,
    )
    await select('回执')
    await shelf.locator('#preview canvas').waitFor()
    await shelf.waitForFunction(
      () =>
        document
          .querySelector('canvas')
          ?.getContext('2d')
          ?.getImageData(50, 130, 1, 1).data[2] > 120,
    )
    await shelf.locator('#next').click()
    await shelf.locator('#page').getByText('2 / 2').waitFor()
    await select('交付清单')
    await shelf.locator('#preview pre').filter({ hasText: '第 1 版' }).waitFor()
    await shelf.locator('#attach').click()
    await shelf.locator('#saved article').first().waitFor()
    const version = await shelf
      .locator('#targets option[value^="version:"]')
      .first()
      .getAttribute('value')
    await shelf.locator('#targets').selectOption(version)
    await shelf.getByText('保存本机交付副本', { exact: true }).click()
    await shelf.locator('#saved article').nth(1).waitFor()
    assert.equal(await shelf.locator('#relations div').count(), 2)
    await snap('shelf', true)
    await shelf.locator('#inventory').click()
    await shelf.locator('#manage[open]').waitFor()
    assert.equal(await shelf.locator('#maintenance article').count(), 3)
    await shelf.locator('#close').click()
    writeFileSync(join(folder, '交付清单.md'), '更新后的源文件')
    await shelf.locator('#refresh').click()
    await shelf.getByText('选择文件查看', { exact: true }).waitFor()
    await select('交付清单')
    await shelf
      .locator('#preview pre')
      .filter({ hasText: '更新后的源文件' })
      .waitFor()
    await shelf.locator('#detach').click()
    await shelf.getByText('请选择一个具体项目文件夹。').waitFor()
    await shelf.getByRole('button', { name: '查看副本', exact: true }).click()
    await shelf.locator('#preview pre').filter({ hasText: '第 1 版' }).waitFor()
    await shelf.locator('#saved .unlink').first().click()
    await shelf
      .getByRole('button', { name: '查看副本', exact: true })
      .waitFor({ state: 'hidden' })
    assert.equal(
      readFileSync(join(folder, '交付清单.md'), 'utf8'),
      '更新后的源文件',
    )
    const state = JSON.stringify(await saved())
    assert.ok(!state.includes('示例文件夹') && !state.includes('交付清单.md'))
    const closed = shelf.waitForEvent('close')
    await page.reload()
    await closed
    assert.deepEqual(errors, [])
    console.log(
      'Project shelf window, isolated preview, PDF paging, DOCX/XLSX/PPTX, images, relations, snapshot, removal and shutdown passed',
    )
  } catch (error) {
    if (!shelf.isClosed())
      console.error(
        (await shelf.locator('body').innerText()).slice(0, 1400),
        errors,
      )
    throw error
  }
} finally {
  await app?.close()
  rmSync(profile, { recursive: true, force: true, maxRetries: 4 })
}
