import assert from 'node:assert/strict'
import test from 'node:test'
import { initialWorkspace } from '../src/domain/seed.ts'
import { dateKey, dayGap, weekStart } from '../src/domain/dates.ts'
import {
  finishSegment,
  minutesFor,
  remaining,
  rounds,
} from '../src/domain/focus.ts'
import {
  active,
  deliveries,
  nextTask,
  projectOrder,
} from '../src/domain/selectors.ts'
import { reportText } from '../src/features/reports/reports.ts'

const source = 'p1'
function running(start: Date) {
  const w = initialWorkspace()
  w.seedDay = '2020-01-01'
  w.timer = {
    source,
    minutes: 25,
    remaining: 1500,
    started: +start,
    phase: 'running',
  }
  return w
}

test('刷新或后台挂起后按截止时间结算，逾时只计一轮', () => {
  const start = new Date(2026, 11, 9, 10)
  const snapshot = JSON.parse(JSON.stringify(running(start)))
  const now = +start + 60 * 60_000
  assert.equal(remaining(snapshot.timer, now), 0)
  const ended = finishSegment(snapshot, now, false)
  assert.equal(ended.timer.phase, 'done')
  assert.equal(ended.sessions[0].end, +start + 25 * 60_000)
  assert.equal(minutesFor(ended, source, false, now), 25)
  assert.equal(rounds(ended, now), 1)
  assert.deepEqual(finishSegment(ended, now + 500, false), ended)
})

test('暂停保存已投入时间，恢复后只补剩余时间', () => {
  const start = new Date(2026, 11, 9, 11)
  const paused = finishSegment(running(start), +start + 5 * 60_000, false)
  assert.equal(paused.timer.phase, 'paused')
  assert.equal(paused.timer.remaining, 1200)
  assert.equal(minutesFor(paused, source, false, +start + 10 * 60_000), 5)
  const resumed = {
    ...paused,
    timer: {
      ...paused.timer,
      started: +start + 10 * 60_000,
      phase: 'running' as const,
    },
  }
  const ended = finishSegment(resumed, +start + 30 * 60_000, false)
  assert.equal(minutesFor(ended, source, false, +start + 30 * 60_000), 25)
  assert.equal(rounds(ended, +start + 30 * 60_000), 1)
})

test('提前结束保留实际投入，跨周与跨日仅计入重叠区间', () => {
  const start = new Date(2026, 11, 6, 23, 55)
  const now = new Date(2026, 11, 7, 0, 5)
  const w = finishSegment(running(start), +now, true)
  assert.equal(w.timer.phase, 'idle')
  assert.equal(w.timer.remaining, 1500)
  assert.equal(rounds(w, +now), 0)
  assert.equal(minutesFor(w, source, false, +now), 5)
  assert.equal(minutesFor(w, source, true, +now), 5)
  assert.equal(dateKey(weekStart(now)), '2026-12-07')
  assert.equal(dayGap('2027-01-02', '2026-12-31'), 2)
})

test('工作室先展示阻塞项目，下一步忽略等待中及已完成的任务', () => {
  const w = initialWorkspace()
  const first = active(w).sort(projectOrder)[0]
  assert.equal(first.id, 'p2')
  assert.equal(nextTask(w, first)?.title, '催后端给接口文档')
  first.archived = true
  assert.ok(!active(w).some((p) => p.id === first.id))
  assert.ok(!deliveries(w).some((p) => p.id === first.id))
})

test('工作报告隔离学习、生活和复盘内容，阶段汇报限定项目', () => {
  const w = initialWorkspace()
  w.drafts[dateKey()] = { best: '个人复盘样本', stuck: '', next: '' }
  const work = reportText(w, 'daily', false, '').body
  const personal = reportText(w, 'daily', true, '').body
  const stage = reportText(w, 'stage', false, 'p2').body
  assert.match(work, /客户官网交付/)
  assert.doesNotMatch(work, /交物业费|个人复盘样本|RAG 检索增强/)
  assert.match(personal, /交物业费/)
  assert.match(personal, /个人复盘样本/)
  assert.match(stage, /催后端给接口文档/)
  assert.doesNotMatch(stage, /客户官网交付|回复财务报销邮件/)
})

test('历史完成事项保留在项目中，当日日报按完成日期归集', () => {
  const w = initialWorkspace()
  const task = w.tasks.find((t) => t.done)!
  task.completedOn = '2020-01-01'
  assert.ok(!reportText(w, 'daily', false, '').body.includes(task.title))
  assert.ok(
    reportText(w, 'stage', false, task.source).body.includes(task.title),
  )
})
