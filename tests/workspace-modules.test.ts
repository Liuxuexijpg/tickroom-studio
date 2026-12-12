import test from 'node:test'
import assert from 'node:assert/strict'
import { exportBackup, readBackup } from '../src/domain/backup.ts'
import { initialWorkspace } from '../src/domain/seed.ts'
import { finishSegment, minutesFor, rounds } from '../src/domain/focus.ts'
import {
  deleteProject,
  projectStages,
  saveProject,
} from '../src/domain/workflow.ts'
import { dateKey } from '../src/domain/dates.ts'
import { reportText } from '../src/features/reports/reports.ts'

test('工作区备份往返保留新字段，接受旧工作区，拒绝损坏数据和未来版本', () => {
  const w = initialWorkspace()
  const roundTrip = (input: unknown) => readBackup(JSON.stringify(input))
  assert.deepEqual(roundTrip(exportBackup(w)), JSON.parse(JSON.stringify(w)))
  const [p] = w.projects,
    t = w.tasks.find((t) => t.source === p.id)!
  const stage = projectStages(p)[0].id
  p.stagePlans = { [stage]: { start: '2026-12-01', end: '2026-12-10' } }
  w.goals = [{ id: 'g', name: '学习目标', pct: 50 }]
  w.noteLinks = { 插件机制: { projectId: p.id, taskId: t.id } }
  p.milestones = [
    {
      id: 'n',
      title: '验收',
      due: '2026-12-10',
      deliverable: '记录',
      criteria: '通过',
      result: 'revision',
      record: '',
    },
  ]
  t.milestoneId = 'n'
  const envelope = exportBackup(w)
  assert.deepEqual(roundTrip(envelope), JSON.parse(JSON.stringify(w)))
  assert.throws(() => roundTrip({ ...envelope, version: 2 }))
  assert.throws(() =>
    roundTrip({ ...envelope, workspace: { ...w, notes: { a: 42 } } }),
  )
  assert.throws(() =>
    roundTrip({
      ...envelope,
      workspace: { ...w, projects: [{ ...p, stage: 55 }] },
    }),
  )
  assert.throws(() =>
    roundTrip({ ...envelope, workspace: { ...w, tasks: [t, t] } }),
  )
})
test('备份正在运行的计时只记录到导出时刻，原计时继续，任务和项目各按实际区间累计', () => {
  const w = initialWorkspace(),
    start = +new Date(2026, 11, 10, 8, 0),
    taskId = w.tasks[1].id
  w.timer = {
    source: 'p1',
    taskId,
    minutes: 25,
    started: start,
    remaining: 1500,
    phase: 'running',
  }
  const now = start + 3 * 60000
  const copy = readBackup(JSON.stringify(exportBackup(w, now)))
  assert.equal(w.timer.phase, 'running')
  assert.equal(copy.timer.phase, 'paused')
  assert.equal(copy.timer.remaining, 22 * 60)
  assert.equal(copy.sessions[0].taskId, taskId)
  assert.equal(minutesFor(copy, 'p1', false, now), 3)
  assert.equal(minutesFor(copy, 'p1', false, now, taskId), 3)
  assert.equal(minutesFor(copy, 'p1', false, now, 'another'), 0)
  assert.equal(rounds(copy, now), 0)
  assert.equal(finishSegment(w, start + 26 * 60000, false).timer.phase, 'done')
})
test('阶段排期在流程调整时保留，移除阶段时同步清理，删除项目保留笔记正文', () => {
  const w = initialWorkspace(),
    p = w.projects[0],
    stages = projectStages(p)
  p.stagePlans = { [stages[0].id]: { start: '2026-12-01', end: '2026-12-10' } }
  w.noteLinks = { 插件机制: { projectId: p.id } }
  const changed = saveProject(
    w,
    {
      ...p,
      stagePlans: undefined,
      stages: ['新名称'],
      stageIds: [stages[0].id],
      stage: 0,
    },
    true,
  )
  assert.deepEqual(changed.projects[0].stagePlans, p.stagePlans)
  const trimmed = saveProject(
    changed,
    { ...changed.projects[0], stageIds: ['new-stage'] },
    true,
  )
  assert.deepEqual(trimmed.projects[0].stagePlans, {})
  assert.deepEqual(deleteProject(w, p.id).noteLinks, {})
  assert.deepEqual(deleteProject(w, p.id).notes, w.notes)
})
test('阶段汇报区分事实与待办，整改按节点归集；个人目标仅进入个人报告', () => {
  const w = initialWorkspace(),
    p = w.projects[1],
    t = w.tasks.find((t) => t.source === p.id)!
  w.goals = [{ id: 'g', name: '私有目标', pct: 25 }]
  p.milestones = [
    {
      id: 'n',
      title: '初验',
      due: dateKey(),
      deliverable: '部署包',
      criteria: '通过',
      result: 'revision',
      record: '需复测',
    },
  ]
  t.milestoneId = 'n'
  const report = reportText(w, 'stage', false, p.id).body
  assert.ok(report.includes('关联事项：' + t.title))
  assert.match(report, /等待跟进/)
  assert.doesNotMatch(report, /私有目标/)
  assert.match(reportText(w, 'daily', true, '').body, /私有目标/)
})
