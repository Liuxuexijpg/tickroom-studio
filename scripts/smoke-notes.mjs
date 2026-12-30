import { checkBrowser } from './browser-check.mjs'
import { deliveryExample } from '../src/domain/deliveryExample.ts'
import assert from 'node:assert/strict'
const w = deliveryExample(),
  p = w.projects[0]
await checkBrowser(w, async ({ read, nav, page, click, snap, requests }) => {
  const modal = page.locator('dialog.modal[open]')
  const box = page.getByLabel('Markdown 正文', { exact: true })
  const name = '核对联调范围'
  const task = '整理联合测试口径'
  await nav('知识库')
  await click('＋ 新笔记')
  await modal.locator('input[name=name]').fill(name)
  await modal.locator('select[name=template]').selectOption('meeting')
  await modal.locator('button[type=submit]').last().click()
  await modal.waitFor({ state: 'hidden' })
  const template = await box.inputValue()
  assert.ok(template.includes('参会与议题'))
  const text = template.replace('- [ ] ', '- [ ] ' + task)
  await box.fill(text + '\n相关节点@集成联调')
  await page
    .locator('.refOptions button')
    .filter({ hasText: '集成联调' })
    .first()
    .click()
  assert.equal((await read()).knowledge[name].refs.length, 1)
  await click('@ 关联')
  await page.getByLabel('搜索关联对象').fill('联调复验')
  await click('版本', page.locator('.refPicker'))
  await page.locator('.refOptions button').first().click()
  assert.equal((await read()).knowledge[name].refs.length, 2)
  await page.locator('.noteChecks summary').first().click()
  await click('转为任务')
  await page.locator('.checkSetup>label select').selectOption(p.id)
  await click('新建并联动')
  assert.equal((await read()).tasks.at(-1).title, task)
  await page.getByLabel('笔记勾选 ' + task).click()
  assert.ok((await read()).tasks.at(-1).done)
  assert.ok((await box.inputValue()).includes('- [x] ' + task))
  await snap('v22-notebook')
  await click('查看任务')
  await modal.locator('select[name=status]').selectOption('todo')
  await modal.locator('button[type=submit]').last().click()
  await modal.waitFor({ state: 'hidden' })
  assert.ok((await box.inputValue()).includes('- [ ] ' + task))
  await page.locator('.historyBox>summary').click()
  await click('保存当前版本')
  const prior = await box.inputValue()
  await box.fill('改成不同的记录')
  await page.locator('.revisionList button').first().click()
  await click('恢复此版本')
  assert.equal(await box.inputValue(), prior)
  await page.setViewportSize({ width: 375, height: 812 })
  await page.locator('.historyBox').scrollIntoViewIfNeeded()
  await snap('v22-notes-phone')
  await click('移入回收站')
  await click('确认移入')
  await page.locator('.noteBin>summary').click()
  await click('恢复', page.locator('.noteBin'))
  assert.equal(await box.inputValue(), prior)
  await page.setViewportSize({ width: 1440, height: 940 })
  await nav('项目管理')
  await page.locator('.portfolioName').first().click()
  await click('资料', page.locator('.drawer'))
  await page.locator('.drawer').getByText(name, { exact: true }).waitFor()
  await click('阶段汇报', page.locator('.drawer'))
  assert.ok(
    !(await modal.locator('.aiReport').inputValue()).includes(
      task + ' · 本次引用',
    ),
  )
  await modal.locator('.reportQuotes summary').click()
  await modal.getByLabel('引用项目笔记', { exact: true }).selectOption(name)
  await modal
    .getByLabel('引用片段', { exact: false })
    .fill(task + ' · 本次引用')
  await click('插入报告')
  assert.ok(
    (await modal.locator('.aiReport').inputValue()).includes(
      '> ' + task + ' · 本次引用',
    ),
  )
  assert.equal(requests.length, 0)
  await snap('v22-quotes')
})
