import assert from 'node:assert/strict'
import { checkBrowser } from './browser-check.mjs'
import { blankWorkspace } from '../src/domain/seed.ts'
import { lessons } from '../src/domain/lessons.ts'
import { recordAnswer } from '../src/domain/practice.ts'
const w = blankWorkspace()
const first = lessons[0],
  old = first.choices.find((value) => value !== first.answer)
const earlier = {
  ...recordAnswer(first, undefined, old, 'good', 25, Date.now() - 5 * 86400000),
  note: '仅在本地对照的上次心得',
}
w.practice = { ['answer:' + crypto.randomUUID()]: earlier }
await checkBrowser(
  w,
  async ({ page, click, snap, read, requests }) => {
    const lead = page.locator('.practiceLead').first()
    assert.ok((await lead.innerText()).includes('回来答一道'))
    assert.equal(
      await lead.evaluate((e) => getComputedStyle(e).display),
      'flex',
    )
    await lead.click()
    await page.setViewportSize({ width: 375, height: 812 })
    await page.locator('.exerciseOptions').waitFor()
    assert.equal(
      await page
        .locator('.studyViewTabs')
        .evaluate((e) => getComputedStyle(e).display),
      'flex',
    )
    await snap('v22-return')
    await page.locator('.exerciseOptions button').nth(first.correct).click()
    const memory = page.locator('.recallCompare')
    assert.ok((await memory.innerText()).includes('上次没答对，这次答对了'))
    await memory.locator('summary').click()
    assert.ok((await memory.innerText()).includes(earlier.note))
    await memory.evaluate((e) => e.scrollIntoView({ block: 'center' }))
    await snap('v22-recall')
    const attempts = Object.values((await read()).practice).filter(
      (a) => a.kind === 'attempt',
    )
    assert.equal(attempts.length, 2)
    await click('让 AI 讲透')
    const input = page.locator('.coachBox details pre').first()
    assert.ok(!(await input.textContent()).includes('上次作答'))
    await page.locator('.comparePrompt input').check()
    assert.ok((await input.textContent()).includes('上次作答'))
    assert.equal(requests.length, 0)
    await click('请 AI 讲这道题')
    await page.locator('.coachResult').waitFor()
    assert.equal(requests.length, 1)
    const sent = JSON.stringify(requests[0])
    assert.ok(sent.includes('上次作答') && !sent.includes(earlier.note))
    await page
      .locator('.coachBox')
      .evaluate((e) => e.scrollIntoView({ block: 'center' }))
    await snap('v22-learn-compare')
    await click('今天就到这')
    await click('回工作室')
    assert.ok((await lead.innerText()).includes('今天学过了'))
    await page.reload()
    await page.locator('.practiceLead.learned').first().waitFor()
    assert.equal(requests.length, 1)
  },
  () => ({
    title: '风险和问题如何区分',
    summary: '先判断是否已经发生。',
    feedback:
      '这次抓住了“已确定”的线索。下次试试把结果尚未确定的情况放进同一个案例。',
    branches: first.branches,
    recall: [
      {
        prompt: '如果环境有三成概率延误，应该怎么记录？',
        answer: '作为风险识别，制定应对办法。',
      },
    ],
  }),
)
