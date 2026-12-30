import { test } from 'node:test'
import assert from 'node:assert/strict'
import { blankWorkspace, initialWorkspace } from '../src/domain/seed.ts'
import { insertTask } from '../src/domain/knowledge.ts'
import { projectStages } from '../src/domain/workflow.ts'
import { dateKey, offsetDate } from '../src/domain/dates.ts'
import {
  activity,
  delayedWork,
  fitTasks,
  staleProjects,
  snooze,
} from '../src/domain/moment.ts'
import { IdleDetector, idleOverlap, subtractIdle } from '../src/domain/idle.ts'
import { workspaceSchema } from '../src/domain/backup.ts'
import { minutesFor, finishSegment } from '../src/domain/focus.ts'
import { recordWork } from '../src/domain/continuity.ts'
const now = +new Date('2026-12-09T14:00:00')
const day = (n = 0) => offsetDate(n, new Date(now))
const w = blankWorkspace()
const p = { ...initialWorkspace().projects[0], start: day(-10) }
const stages = projectStages(p)
const target = insertTask(w, 'study', 't', '练习听力', false)
const work = {
  ...target,
  area: 'work' as const,
  source: p.id,
  id: 'b',
  title: '核对发布清单',
  due: day(),
  estimateMinutes: 15,
}
const data = { ...w, projects: [p], tasks: [target, work] }
test('空档推荐遵循预算、阶段、排期、可用性与依赖，未估时先做五分钟', () => {
  const blocked = [
    { ...work, id: 'blocked', dependsOn: ['b'] },
    { ...work, id: 'next', stageId: stages[p.stage + 1].id },
    { ...work, id: 'waiting', status: 'waiting' as const },
    { ...work, id: 'long', estimateMinutes: 16 },
    { ...work, id: 'done', done: true },
    { ...work, id: 'later', plannedFor: day(), plannedTime: '14:01' },
    { ...work, id: 'tomorrow', plannedFor: day(1) },
    { ...work, id: 'muted', mutedInFamily: true },
    {
      ...work,
      id: 'timed',
      estimateMinutes: undefined,
      plannedFor: day(),
      plannedTime: '13:30',
      plannedEnd: '14:30',
    },
  ]
  const schedule = { ...data, tasks: [...data.tasks, ...blocked] }
  const short = fitTasks(schedule, 5, now)
  assert.equal(short.length, 1)
  assert.equal(short[0].duration, 5)
  assert.equal(short[0].estimate, undefined)
  assert.deepEqual(
    fitTasks(schedule, 15, now).map((r) => r.task.id),
    ['b', 't'],
  )
  assert.equal(
    fitTasks(schedule, 30, now).filter((x) => x.task.id === 'long').length,
    1,
  )
  assert.equal(
    fitTasks(schedule, 60, now).find((x) => x.task.id === 'timed')?.duration,
    60,
  )
})
test('连续三次顺延提示拆分，有子步骤不再提示。项目暂缓可以撤回且不影响交付日', () => {
  const history = [1, 2, 3].map((i) => ({
    day: day(i - 3),
    from: day(i - 1),
    to: day(i),
    field: 'plan' as const,
  }))
  const tasks = [{ ...work, scheduleHistory: history }]
  assert.equal(delayedWork({ ...data, tasks })[0].count, 3)
  assert.equal(
    delayedWork({
      ...data,
      tasks: [...tasks, { ...work, id: 'sub', parentId: 'b' }],
    }).length,
    0,
  )
  assert.equal(staleProjects(data, day())[0].days, 10)
  assert.equal(
    staleProjects({ ...data, projects: [{ ...p, advancedOn: day(-5) }] }, day())
      .length,
    0,
  )
  const held = snooze(data, p, day(4), day())
  assert.equal(staleProjects(held, day()).length, 0)
  assert.equal(staleProjects(held, day(4)).length, 1)
  assert.equal(held.projects[0].due, p.due)
  assert.equal(held.tasks[1].due, work.due)
  assert.equal(
    staleProjects(snooze(held, held.projects[0], '', day()), day()).length,
    1,
  )
  assert.throws(() => snooze(held, held.projects[0], day(-1), day()))
  assert.throws(() => snooze(held, held.projects[0], '2027-02-30', day()))
})
test('热力图区分跨夜专注、补记工作、完成任务与练习。补记归到工作当日', () => {
  const start = +new Date(day(-1) + 'T23:42:00')
  const before = recordWork(
    data,
    {
      day: day(-1),
      source: p.id,
      title: '补交单据',
      minutes: 32,
      mark: 'done',
      summary: '核对清单',
    },
    'f'.repeat(32),
    'manual',
    now,
  )
  const rec = {
    ...before,
    sessions: [
      { start, end: start + 25 * 60000, source: 'study', round: true },
    ],
    practice: {
      exam: {
        kind: 'attempt' as const,
        course: 'pm' as const,
        skill: '治理',
        title: '预习',
        lesson: 'x',
        date: day(),
        at: now,
        response: 'A',
        result: 'good' as const,
        seconds: 20,
        stage: 1,
        next: day(2),
        note: '',
      },
    },
  }
  const list = activity(rec, now)
  assert.equal(list.at(-1)!.date, day())
  assert.equal(list.at(-1)!.practice, 1)
  assert.equal(list.at(-1)!.focus, 7)
  assert.equal(list.at(-2)!.focus, 18)
  assert.equal(list.at(-2)!.extra, 32)
  assert.equal(list.at(-1)!.extra, 0)
  assert.equal(list.at(-2)!.work, 1)
  assert.equal(list.length, 15 * 7 + 3)
  assert.equal(dateKey(new Date(now)), day())
})
test('空闲检测在五分钟后回到桌面才提示，切换工作区和时钟回退会重置', () => {
  const detector = new IdleDetector()
  assert.equal(detector.observe('a', now, 0), undefined)
  assert.equal(detector.observe('a', now + 11000, 11), undefined)
  assert.equal(detector.observe('a', now + 80000, 0), undefined)
  detector.observe('a', now + 90000, 10)
  assert.deepEqual(detector.observe('a', now + 400000, 1), {
    from: now + 80000,
    to: now + 399000,
  })
  detector.observe('a', now + 500000, 50)
  assert.equal(detector.observe('b', now + 960000, 0), undefined)
  detector.observe('b', now + 990000, 22)
  assert.equal(detector.observe('b', now, 0), undefined)
})
test('确认扣除只切走与专注重叠的时段。保留离开前、回到电脑后和其他任务的时间', () => {
  const start = now - 20 * 60000
  const active = {
    ...data,
    timer: {
      ...data.timer,
      minutes: 25,
      remaining: 1500,
      phase: 'running' as const,
      started: start,
      taskId: 't',
      source: 'study',
    },
  }
  const range = { from: start + 4 * 60000, to: start + 16 * 60000 }
  assert.equal(idleOverlap(active, range, now), 720)
  const rest = subtractIdle(active, active, range, now)
  assert.equal(rest.sessions.length, 2)
  assert.equal(rest.timer.phase, 'paused')
  assert.equal(rest.timer.remaining, 17 * 60)
  assert.equal(minutesFor(rest, 'study', 'all', now), 8)
  assert.equal(idleOverlap(rest, range, now), 0)
  assert.ok(workspaceSchema.safeParse(rest).success)
  assert.throws(() => subtractIdle(rest, active, range, now))
  const done = finishSegment(active, now + 600000, false)
  const recovered = subtractIdle(
    done,
    done,
    { from: now - 60000, to: now + 550000 },
    now + 600000,
  )
  assert.equal(recovered.timer.remaining, 360)
  assert.equal(recovered.sessions[0].round, false)
  const other = {
    ...done,
    timer: { ...active.timer, started: now + 6 * 60000 },
  }
  assert.equal(
    subtractIdle(other, other, range, now + 600000).timer,
    other.timer,
  )
})
