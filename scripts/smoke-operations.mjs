import { checkBrowser } from './browser-check.mjs'
import assert from 'node:assert/strict'
import { initialWorkspace } from '../src/domain/seed.ts'
const w = initialWorkspace()
w.tasks[1].description = '保留在本机的研发内容'
const split = {
  steps: [
    { title: '准备联调样例', minutes: 5 },
    { title: '模拟回执', minutes: 15 },
  ],
}
const checkpoint = { done: '已部署预览', pending: '待复测', next: '对比结果' }
await checkBrowser(
  w,
  async ({ page, read, click, nav, snap, requests }) => {
    await nav('任务清单')
    await page
      .locator('.inboxRow')
      .filter({ hasText: w.tasks[1].title })
      .locator('.inboxTitle')
      .click()
    await page.locator('.draftSteps>summary').click()
    await page.setViewportSize({ width: 360, height: 820 })
    await click('让 AI 拆分')
    await page.getByLabel('添加步骤 1').waitFor()
    assert.equal(requests.length, 1)
    assert.ok(!JSON.stringify(requests).includes(w.tasks[1].description))
    assert.equal(await page.locator('.choiceLine input:checked').count(), 0)
    await page.getByLabel('添加步骤 1').check()
    await page.getByLabel('步骤名称 1').fill('取一条联调样例')
    await snap('v20-split')
    await click('保存', page.locator('dialog[open]'))
    await page.locator('dialog[open]').waitFor({ state: 'hidden' })
    const first = await read()
    assert.equal(first.tasks.length, w.tasks.length + 1)
    assert.equal(first.tasks.at(-1).parentId, w.tasks[1].id)
    assert.equal(first.tasks.at(-1).title, '取一条联调样例')
    await page.setViewportSize({ width: 1440, height: 940 })
    await nav('项目管理')
    await page
      .locator('.portfolioName')
      .filter({ hasText: w.projects[0].name })
      .first()
      .click()
    await page
      .locator('.emptyHandoff')
      .getByText(/记下工作现场/)
      .click()
    await page.locator('.draftSteps>summary').click()
    await click('根据进展起草')
    await click('填入表单')
    assert.equal(
      await page.getByLabel('回来先做什么').inputValue(),
      checkpoint.next,
    )
    assert.ok(!JSON.stringify(requests).includes('整理插件初始化流程'))
    assert.ok(!JSON.stringify(requests).includes(w.tasks[1].description))
    assert.equal((await read()).projects[0].returnPoint, undefined)
    await click('保存工作现场')
    await page.locator('dialog[open]').waitFor({ state: 'hidden' })
    await page.reload()
    await nav('任务清单')
    await click('助手记录')
    await page.locator('.opItem').last().locator('summary').click()
    await snap('v20-compare')
    assert.equal(Object.keys((await read()).operations).length, 2)
    await click('清除全部执行记录')
    await click('确认清除')
    await page.locator('.opItem').waitFor({ state: 'detached' })
    assert.equal(Object.keys((await read()).operations).length, 0)
    assert.equal((await read()).tasks.length, first.tasks.length)
  },
  (_m, n) => (n === 1 ? split : checkpoint),
)
