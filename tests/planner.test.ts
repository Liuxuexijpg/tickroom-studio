import test from 'node:test'
import assert from 'node:assert/strict'
import { initialWorkspace, blankWorkspace } from '../src/domain/seed.ts'
import {
  taskClashes,
  parseSteps,
  schedule,
  commitSchedule,
  planErrors,
  defaultWindow,
  stepsFromPending,
  withProgress,
  scheduleConflicts,
  targetError,
  templateSteps,
  type PlanTarget,
} from '../src/domain/planner.ts'
import { localPlans, applyPlans, commandDialog } from '../src/domain/capture.ts'
import { readBackup, exportBackup } from '../src/domain/backup.ts'
import { replaceTask } from '../src/domain/taskList.ts'
import { agendaEntries } from '../src/domain/agenda.ts'
import { dateKey, offsetDate } from '../src/domain/dates.ts'

const monday = '2027-01-04'
const now = new Date(monday + 'T19:07:00')
const target: PlanTarget = {
  name: '读完课程',
  area: 'study',
  source: 'study',
  priority: 'high',
  deadline: '2027-01-10',
  start: monday,
  autoProgress: true,
  window: {
    ...defaultWindow,
    startTime: '19:00',
    endTime: '20:00',
    spread: false,
  },
}
const steps = parseSteps([
  { title: '自测', minutes: 25 },
  { title: '练习', minutes: 20 },
])
test('指令保留目标，模型只能起草步骤，不能指定任务标识和时间', () => {
  assert.deepEqual(commandDialog('帮我规划明年 5 月考完英语'), {
    kind: 'planner',
    prompt: '明年 5 月考完英语',
  })
  assert.equal(
    localPlans(blankWorkspace(), '明年 5 月考完英语', monday)[0].due,
    '2028-05',
  )
  assert.equal(
    localPlans(blankWorkspace(), '明年 6 月 之前考完英语', monday)[0].due,
    '2028-05-31',
  )
  assert.equal(
    localPlans(blankWorkspace(), '明年 2 月 29 日参加考试', monday)[0].due,
    '2028-02-29',
  )
  assert.deepEqual(
    parseSteps([
      {
        title: '短时练习',
        minutes: 10,
        taskId: 'real',
        time: '00:00',
        due: monday,
      },
    ]),
    [{ title: '短时练习', minutes: 10, description: '' }],
  )
  for (const bad of [
    [],
    [{ title: '', minutes: 20 }],
    [{ title: '练习', minutes: 0 }],
    [{ title: '测试', minutes: '25' }],
    Array(61).fill({ title: 'too many', minutes: 25 }),
  ])
    assert.throws(() => parseSteps(bad))
})
test('预留未定时任务、现有定时和未来重复，避开项目交付与验收', () => {
  const w = applyPlans(
    blankWorkspace(),
    localPlans(blankWorkspace(), '每天19点半练习，今天回电话', monday),
  )
  w.projects = [
    {
      ...initialWorkspace().projects[0],
      due: '2027-01-05',
      milestones: [
        {
          id: 'first',
          title: '验收',
          result: 'pending',
          due: '2027-01-06',
          record: '',
          criteria: '',
          deliverable: '',
        },
      ],
    },
  ]
  const { planned, protectedDates, freeDays } = schedule(w, target, steps, now)
  assert.deepEqual(protectedDates, ['2027-01-05', '2027-01-06'])
  assert.equal(freeDays, 3)
  assert.deepEqual(
    planned.map((s) => [s.due, s.time]),
    [
      ['2027-01-07', '19:00'],
      ['2027-01-08', '19:00'],
    ],
  )
  assert.deepEqual(planErrors(w, target, planned, now), ['', ''])
  const changed = [
    { ...planned[0], due: '2027-01-06' },
    { ...planned[1], time: '19:20' },
  ]
  const errors = planErrors(w, target, changed, now)
  assert.match(errors[0], /交付/)
  assert.match(errors[1], /练习/)
  assert.throws(() => commitSchedule(w, target, changed, now))
  assert.equal(w.tasks.length, 2)
})
test('今日排期从未来空档开始，跨夜重叠、手动冲突和时间不足会阻止写入', () => {
  const w = blankWorkspace()
  const exact = { ...target, deadline: monday }
  const { planned } = schedule(w, exact, steps, now)
  assert.deepEqual(
    planned.map((s) => s.time),
    ['19:10', '19:35'],
  )
  const overlap = [planned[0], { ...planned[1], time: '19:20' }]
  assert.ok(planErrors(w, exact, overlap, now).every((v) => v.includes('重叠')))
  assert.throws(() => commitSchedule(w, exact, overlap, now))
  const over = schedule(w, exact, [...steps, ...steps], now)
  assert.equal(over.planned.length, 4)
  assert.equal(over.planned[2].due, '')
  assert.throws(() => commitSchedule(w, exact, over.planned, now))
  const overnight = applyPlans(
    w,
    localPlans(w, '2027-01-03 23:50整理，2027-01-04 00:10备份', monday),
  )
  assert.equal(scheduleConflicts(overnight, monday, 1).length, 1)
  assert.deepEqual(
    taskClashes(overnight, '2027-01-03', '23:55', 20, overnight.tasks[0].id),
    ['备份'],
  )
  assert.deepEqual(taskClashes(overnight, monday, '00:40', 30), [])
  assert.equal(
    scheduleConflicts(
      {
        ...overnight,
        tasks: overnight.tasks.map((t) => ({ ...t, estimateMinutes: 15 })),
      },
      monday,
      1,
    ).length,
    0,
  )
})
test('分散模式使用可用日期，保留月份精度，完成和重新打开联动目标进度', () => {
  const w = blankWorkspace()
  const t = {
    ...target,
    deadline: '2027-01',
    window: { ...target.window, spread: true },
  }
  const { planned } = schedule(w, t, steps, now)
  assert.deepEqual(
    planned.map((s) => s.due),
    [monday, '2027-01-30'],
  )
  const saved = commitSchedule(w, t, planned, now)
  assert.equal(saved.goals?.[0].due, '2027-01')
  assert.equal(saved.tasks[0].goalId, saved.goals?.[0].id)
  const restored = readBackup(JSON.stringify(exportBackup(saved)))
  assert.deepEqual(restored.goals?.[0].planWindow, t.window)
  assert.equal(restored.tasks[0].estimateMinutes, 25)
  const half = withProgress(
    replaceTask(restored, { ...restored.tasks[0], done: true }, +now),
  )
  assert.equal(half.goals?.[0].pct, 50)
  const all = withProgress(
    replaceTask(half, { ...half.tasks[1], done: true }, +now),
  )
  assert.equal(agendaEntries(all).length, 1)
  assert.match(agendaEntries(all)[0].detail, /待确认/)
  assert.equal(
    agendaEntries({
      ...all,
      goals: all.goals?.map((g) => ({ ...g, achievedOn: '2026-12-12' })),
    }).length,
    0,
  )
  const reopened = withProgress(
    replaceTask(all, { ...all.tasks[1], done: false }, +now),
  )
  assert.equal(reopened.goals?.[0].pct, 50)
})
test('重排只移动同目标的可调任务，保留进行中、等待、已完成、重复和正在专注的任务', () => {
  const w = blankWorkspace()
  const plan = schedule(w, target, steps, now)
  const saved = commitSchedule(w, target, plan.planned, now)
  const old = saved.tasks[1]
  saved.tasks.push(
    { ...old, id: 'done', done: true },
    { ...old, id: 'waiting', status: 'waiting' },
    { ...old, id: 'doing', status: 'doing' },
    { ...old, id: 'daily', repeat: 'daily' },
    { ...old, id: 'focus' },
    { ...old, id: 'other', goalId: undefined },
  )
  saved.timer = {
    ...saved.timer,
    phase: 'running',
    started: +now,
    taskId: 'focus',
  }
  const t = { ...target, id: saved.goals?.[0].id, start: '2027-01-06' }
  const pending = stepsFromPending(saved, t.id)
  assert.equal(pending.length, 2)
  const next = schedule(saved, t, pending, now)
  const updated = commitSchedule(saved, t, next.planned, now)
  assert.deepEqual(updated.tasks.slice(2), saved.tasks.slice(2))
  assert.equal(updated.tasks.length, saved.tasks.length)
  assert.equal(updated.tasks[0].due, '2027-01-06')
  assert.equal(updated.tasks[0].id, saved.tasks[0].id)
  const stale = replaceTask(saved, { ...saved.tasks[0], done: true }, +now)
  assert.throws(() => commitSchedule(stale, t, next.planned, now))
})
test('无空档、跨天与过期限制有清晰错误，离线模板会遵守时间窗', () => {
  assert.match(targetError({ ...target, start: '2027-01-02' }, now), /今天/)
  assert.match(
    targetError({ ...target, window: { ...defaultWindow, weekdays: [] } }, now),
    /星期/,
  )
  assert.match(
    targetError(
      { ...target, window: { ...defaultWindow, endTime: '01:00' } },
      now,
    ),
    /结束/,
  )
  assert.equal(
    templateSteps({
      ...target,
      window: { ...defaultWindow, startTime: '12:00', endTime: '12:10' },
    }).every((s) => s.minutes <= 10),
    true,
  )
})
test('随机容量下排期不会越过时间窗，所有已排步骤无重叠且可通过最终校验', () => {
  let seed = 17
  const random = (n) => {
    seed = (seed * 16807) % 2147483647
    return seed % n
  }
  for (let i = 0; i < 75; i++) {
    const w = blankWorkspace()
    const t = {
      ...target,
      window: { ...target.window, spread: i % 2 === 0 },
      deadline: offsetDate(random(45), now),
    }
    const batch = Array.from({ length: random(20) + 1 }, (_, k) => ({
      title: '步骤' + k,
      description: '',
      minutes: 5 + random(55),
    }))
    const { planned } = schedule(w, t, batch, now)
    const placed = planned.filter((s) => s.due)
    assert.equal(planned.length, batch.length)
    assert.ok(placed.every((s) => s.due >= dateKey(now) && s.due <= t.deadline))
    assert.deepEqual(planErrors(w, t, placed, now).filter(Boolean), [])
  }
})
test('长期学习目标支持可选练习节奏并限制批量大小', () => {
  const steps = templateSteps(
    { ...target, name: '英语学习', deadline: '2027-06' },
    3,
  )
  assert.equal(steps.length, 60)
  assert.equal(new Set(steps.map((x) => x.title)).size, 60)
})
