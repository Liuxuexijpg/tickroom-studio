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
let app, page
async function launch() {
  app = await _electron.launch({
    executablePath,
    args: ['.', '--disable-gpu'],
    env: { ...process.env, TICKROOM_TEST_PROFILE: profile },
    timeout: 30000,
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
const read = () => page.evaluate(() => window.tickroom.load().value)
const snap = async (name) => {
  if (!process.env.TICKROOM_SCREENSHOTS) return
  await page.evaluate(() => document.fonts.ready)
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
  await button('创建空白工作区').waitFor()
  await snap('onboarding')
  assert.equal((await read()).data, null)
  assert.equal(await page.evaluate(() => typeof window.require), 'undefined')
  await click('创建空白工作区')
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
  await nav('系统设置')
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
  await app.close()
  await launch()
  assert.equal((await read()).data.tasks.length, 2)
  assert.equal(
    Object.values((await read()).data.reports)[0],
    '# 独立测试报告\n\n工作进度',
  )
  await nav('系统设置')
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
  assert.deepEqual(errors, [])
  console.log(
    'Desktop smoke passed: isolated profile, SQLite, directory change, report archive, restart, import and recovery.',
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
  if (app) await app.close().catch(() => {})
  rmSync(root, { recursive: true, force: true, maxRetries: 6, retryDelay: 250 })
}
