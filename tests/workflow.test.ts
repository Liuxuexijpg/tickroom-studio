import test from 'node:test'
import { minutesFor, rounds } from '../src/domain/focus.ts'
import assert from 'node:assert/strict'
import { initialWorkspace } from '../src/domain/seed.ts'
import { deliveries, projectOrder } from '../src/domain/selectors.ts'
import {
  deleteProject,
  projectDates,
  projectStages,
  saveProject,
  stageName,
  nextDeliveryDate,
} from '../src/domain/workflow.ts'
import { reportText } from '../src/features/reports/reports.ts'
import type { Milestone } from '../src/domain/model.ts'

const node: Milestone = {
  id: 'gate',
  title: '一期验收',
  due: '2027-02-01',
  stageId: 'legacy-0',
  deliverable: '演示环境',
  criteria: '客户用例通过',
  result: 'pending',
  record: '',
}

test('旧项目的阶段、任务和节点在改名及重排后仍指向原阶段', () => {
  const w = initialWorkspace(),
    p = w.projects[0],
    rows = projectStages(p)
  p.milestones = [node]
  const task = w.tasks.find((t) => t.source === p.id)!
  task.stageId = rows[0].id
  const newRows = [rows[1], { ...rows[0], name: '合同评审' }, ...rows.slice(2)]
  const changed = saveProject(
    w,
    {
      ...p,
      stages: newRows.map((s) => s.name),
      stageIds: newRows.map((s) => s.id),
      stage: 1,
    },
    true,
  )
  const updated = changed.projects[0]
  assert.equal(
    stageName(updated, changed.tasks.find((t) => t.id === task.id)?.stageId),
    '合同评审',
  )
  assert.equal(stageName(updated, updated.milestones![0].stageId), '合同评审')
  const removed = saveProject(
    changed,
    { ...updated, stages: [rows[1].name], stageIds: [rows[1].id], stage: 0 },
    true,
  )
  assert.equal(removed.tasks.find((t) => t.id === task.id)?.stageId, undefined)
  assert.deepEqual(removed.projects[0].milestones, [
    { ...node, stageId: undefined },
  ])
})

test('可删除已归档或正在专注的项目，只清理对应数据', () => {
  const w = initialWorkspace(),
    p = w.projects[0]
  p.archived = true
  p.milestones = [node]
  w.timer = { ...w.timer, source: p.id, phase: 'running', started: Date.now() }
  w.sessions = [
    { source: p.id, start: 10, end: 20, round: false },
    { source: 's1', start: 0, end: 5, round: false },
  ]
  w.reports = { prior: '以前签发的报告' }
  const removed = deleteProject(w, p.id)
  assert.ok(!removed.projects.some((x) => x.id === p.id))
  assert.deepEqual(
    removed.tasks,
    w.tasks.filter((t) => t.source !== p.id),
  )
  assert.deepEqual(removed.sessions, [w.sessions[1]])
  assert.equal(removed.timer.phase, 'idle')
  assert.equal(removed.timer.source, 'p2')
  assert.deepEqual(removed.reports, w.reports)
  assert.equal(deleteProject(removed, p.id), removed)
  const none = removed.projects.reduce(
    (ws, p) => deleteProject(ws, p.id),
    removed,
  )
  assert.equal(none.projects.length, 0)
  assert.equal(minutesFor(none, p.id), 0)
  assert.equal(rounds(none), 1)
  assert.equal(none.timer.source, 's1')
  assert.deepEqual(none.sessions, [w.sessions[1]])
})

test('多期验收出现在时间轴与汇报，完成一个节点后转向下一项', () => {
  const w = initialWorkspace(),
    p = w.projects[0]
  p.due = '2027-04-12'
  p.milestones = [
    { ...node, result: 'accepted', record: '一期已签字' },
    {
      ...node,
      id: 'two',
      title: '二期验收',
      due: '2027-03-02',
      result: 'revision',
    },
  ]
  assert.deepEqual(
    projectDates(p).map((d) => d.delivery),
    ['一期验收', '二期验收', p.delivery],
  )
  assert.equal(nextDeliveryDate(p), '2027-03-02')
  assert.deepEqual(
    deliveries(w)
      .filter((d) => d.id === p.id)
      .map((d) => d.delivery),
    ['二期验收', p.delivery],
  )
  assert.ok(
    projectOrder(p, { ...p, id: 'later', milestones: [], due: '2027-03-09' }) <
      0,
  )
  const report = reportText(w, 'stage', false, p.id).body
  assert.match(report, /二期验收.*待整改/)
  assert.match(report, /一期已签字/)
  assert.match(report, /客户用例通过/)
})
