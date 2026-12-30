import { checkBrowser } from './browser-check.mjs'
import assert from 'node:assert/strict'
import { blankWorkspace, initialWorkspace } from '../src/domain/seed.ts'
import { dateKey, offsetDate } from '../src/domain/dates.ts'
import { insertTask } from '../src/domain/knowledge.ts'
const w = blankWorkspace()
const p = { ...initialWorkspace().projects[0], start: offsetDate(-10) }
w.projects = [p]
const task = {
  ...insertTask(w, p.id, 'short', '校对验收清单', false),
  estimateMinutes: 5,
  due: dateKey(),
  scheduleHistory: [1, 2, 3].map((i) => ({
    day: offsetDate(i - 4),
    from: offsetDate(i - 4),
    to: offsetDate(i - 3),
    field: 'plan',
  })),
}
w.tasks = [
  task,
  {
    ...task,
    id: 'later',
    title: '预演上线操作',
    estimateMinutes: 35,
    scheduleHistory: undefined,
  },
  {
    ...task,
    id: 'blocked',
    title: '发布验收清单',
    dependsOn: [task.id],
    scheduleHistory: undefined,
  },
  {
    ...insertTask(w, 'study', 'learn', '复习两道进度题', true),
    completedOn: offsetDate(-1),
  },
]
w.sessions = Array.from({ length: 105 }, (_, i) => {
  const start = +new Date(offsetDate(-i) + 'T00:00:00')
  return {
    start,
    end: start + ((i * 17) % 95) * 60000,
    source: 'study',
    round: true,
  }
})
  .reverse()
  .filter(
    (s) =>
      s.end < Date.now() && s.end > s.start && new Date(s.start).getDay() !== 6,
  )
await checkBrowser(w, async ({ read, click, nav, page, snap, requests }) => {
  const section = page.locator('.right .moment')
  const hints = section.locator('.hintToggle')
  await hints.click()
  await click('AI 拆小步', section)
  await page.locator('dialog.modal[open] details.draftSteps[open]').waitFor()
  assert.equal(requests.length, 0)
  await page.keyboard.press('Escape')
  await page.locator('dialog.modal[open]').waitFor({ state: 'hidden' })
  const row = section.locator('.momentHint').filter({ hasText: p.name })
  await click('稍后提醒', row)
  await row.getByLabel('暂缓至 ' + p.name).fill(offsetDate(4))
  await snap('v22-remind')
  await click('暂缓至该日', row)
  assert.equal((await read()).projects[0].remindAfter, offsetDate(4))
  assert.equal((await read()).projects[0].due, p.due)
  await nav('项目管理')
  await page.locator('.portfolioName').first().click()
  await click('恢复提醒', page.locator('.snoozed'))
  assert.ok(!(await read()).projects[0].remindAfter)
  await page.keyboard.press('Escape')
  await nav('工作室')
  await click('空档 5 分钟', section)
  const pick = section.locator('.momentPick')
  assert.ok((await pick.innerText()).includes(task.title))
  assert.ok(!(await pick.innerText()).includes('换一个'))
  await snap('v22-moment')
  await click('开始 5 分钟', pick)
  const timer = (await read()).timer
  assert.equal(timer.taskId, task.id)
  assert.equal(timer.minutes, 5)
  assert.equal(timer.phase, 'running')
  await nav('复盘与档案')
  const heat = page.locator('.heatmap')
  await heat.locator('.heatGrid').scrollIntoViewIfNeeded()
  await snap('v22-calendar')
  await click('任务', heat)
  await heat.locator('.heatGrid button').nth(-2).click()
  assert.ok(
    (await heat.locator('.heatDetail').innerText()).includes('复习两道进度题'),
  )
  await click('回到今天', heat)
  await click('练习', heat)
  await page.setViewportSize({ width: 375, height: 812 })
  await click('专注', heat)
  await heat.evaluate((e) => e.scrollIntoView({ block: 'start' }))
  await snap('v22-heat')
  await click('只答一道 · 约 1 分钟 →', heat)
  await page.locator('.exerciseOptions').waitFor()
  await snap('v22-study')
  assert.equal(requests.length, 0)
})
