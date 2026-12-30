import { checkBrowser } from './browser-check.mjs'
import assert from 'node:assert/strict'
import { deliveryExample } from '../src/domain/deliveryExample.ts'
import { dateKey, offsetDate } from '../src/domain/dates.ts'
const w = deliveryExample()
const p = w.projects[0]
await checkBrowser(w, async ({ read, click, nav, snap, page }) => {
  await nav('项目管理')
  const first = page.locator('.portfolioName').first()
  await page.locator('.dependencyImpact summary').first().click()
  await click('谁在等我')
  await snap('v21-dependencies')
  await first.click()
  const drawer = page.locator('.drawer')
  await drawer.locator('.pinProject').click()
  assert.equal((await read()).projects[0].pinned, true)
  await click('结构', drawer)
  await page.locator('.planTree').waitFor()
  await snap('v21-tree')
  await page.locator('.priorStages').click()
  await page
    .locator('.treeHead')
    .first()
    .getByText('商机评估', { exact: true })
    .waitFor()
  await page.locator('.priorStages').click()
  await click('资料', drawer)
  await page
    .locator('.fileRecord')
    .getByText(/V1.1 草稿/)
    .first()
    .waitFor()
  await click('结构', drawer)
  await page.locator('.templateMaker summary').click()
  await page.getByLabel('新模板名称').fill('全流程测试交付')
  await click('保存模板')
  await page.getByText(/全流程测试交付 · 13/).waitFor()
  assert.equal(Object.values((await read()).templates).length, 1)
  await page
    .locator('.liveStage')
    .getByText('阶段排期', { exact: true })
    .click()
  await page.locator('.delayEditor summary').click()
  await click('预览影响')
  await snap('v21-shift')
  const choices = page.locator('.moveList input:checked')
  assert.ok((await choices.count()) > 10)
  await page.locator('.delayEditor .primary').click()
  await page.locator('dialog[open]').waitFor({ state: 'hidden' })
  const changed = (await read()).projects[0]
  assert.equal(changed.due, p.due)
  assert.equal(changed.stagePlans['step-8'].end, offsetDate(8))
  await click('撤销')
  assert.equal(
    (await read()).projects[0].stagePlans['step-8'].end,
    offsetDate(5),
  )
  await click('阶段收尾', page.locator('.liveStage'))
  await page.locator('.finishStage input[type=checkbox]').last().check()
  await page.getByLabel('阶段总结').fill('完成联调初测，遗留一项复验')
  await page.locator('.finishStage button.primary').click()
  await page.locator('dialog[open]').waitFor({ state: 'hidden' })
  assert.equal((await read()).projects[0].stage, 8)
  assert.equal((await read()).projects[0].handovers[0].moved.length, 1)
  await page
    .locator('.detailSwitcher')
    .getByText('验收', { exact: false })
    .click()
  await page
    .locator('.acceptanceNode')
    .filter({ hasText: '联调复验' })
    .locator('.versionLink')
    .click()
  await page.locator('.versionGrid').waitFor()
  await snap('v21-versions')
  await page.setViewportSize({ width: 360, height: 820 })
  await snap('v21-versions-phone')
  await page.locator('.versionBook .primary').click()
  await page.locator('[name=changes]').fill('补交测试记录')
  await click('保存版本')
  await page.locator('.versionBook form').waitFor({ state: 'hidden' })
  assert.equal(
    (await read()).projects[0].milestones.find((m) => m.title === '联调复验')
      .versions.length,
    3,
  )
  await click('关闭弹窗')
  await page.setViewportSize({ width: 1440, height: 940 })
  if (await drawer.isVisible()) await click('关闭详情')
  await nav('项目管理')
  await click('新建项目')
  await page
    .getByText('流程模板', { exact: false })
    .locator('select')
    .first()
    .selectOption({ label: '全流程测试交付' })
  await page.keyboard.press('Escape')
  await nav('总日程')
  const chip = page
    .locator('.dayItem[draggable]')
    .filter({ hasText: '修复出库' })
    .first()
  const day = page.locator('.agendaDay[aria-label^="' + dateKey() + '"]')
  if (process.argv.includes('--webkit')) {
    await page.getByLabel('安排时间 修复出库回执重复扣减').first().click()
  } else {
    const target = await day.evaluate((el) =>
      (el.nextElementSibling || el.previousElementSibling)
        .getAttribute('aria-label')
        .slice(0, 10),
    )
    await chip.dragTo(page.locator('.agendaDay[aria-label^="' + target + '"]'))
  }
  await page.locator('.scheduleForm').waitFor()
  await page.getByLabel('计划日期').fill(offsetDate(1))
  await page.getByLabel('开始时间').fill('15:00')
  await page.getByLabel('结束时间').fill('16:00')
  await click('保存计划')
  await page.locator('dialog[open]').waitFor({ state: 'hidden' })
  const t = (await read()).tasks.find((t) => t.title === '修复出库回执重复扣减')
  assert.equal(t.due, dateKey())
  assert.equal(t.plannedFor, offsetDate(1))
  assert.equal(t.plannedEnd, '16:00')
  await nav('任务清单')
  const affected = page
    .locator('.inboxRow')
    .filter({ hasText: '验证重试与补偿链路' })
  assert.ok(await affected.locator('.inboxStatus select').isDisabled())
  await page
    .locator('.inboxRow')
    .filter({ hasText: '修复出库回执重复扣减' })
    .getByRole('checkbox')
    .click()
  await page
    .locator('.inboxRow')
    .filter({ hasText: '等 ERP 团队补发异常样单' })
    .getByRole('checkbox')
    .click()
  assert.ok(
    (await read()).tasks
      .filter((t) =>
        ['等 ERP 团队补发异常样单', '修复出库回执重复扣减'].includes(t.title),
      )
      .every((t) => t.done),
  )
  assert.ok(await affected.locator('.inboxStatus select').isEnabled())
  await affected
    .getByRole('button', { name: '验证重试与补偿链路', exact: true })
    .click()
  await page.locator('.dependencyChoice summary').click()
  await snap('v21-task')
})
