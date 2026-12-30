import test from 'node:test'
import assert from 'node:assert/strict'
import { deliveryExample } from '../src/domain/deliveryExample.ts'
import { dateKey, dayGap, offsetDate } from '../src/domain/dates.ts'
import {
  workspaceSchema,
  exportBackup,
  readBackup,
} from '../src/domain/backup.ts'
import { removeTask } from '../src/domain/taskList.ts'
import { withProgress } from '../src/domain/planner.ts'
import { nextTask } from '../src/domain/selectors.ts'
import { timeRange, stageRows, position } from '../src/domain/timeline.ts'
import { applyChanges, changes, merge } from '../src/domain/cloud.ts'

const now = new Date(2027, 0, 1, 14, 30)
test('联调示例在跨年、闰日和月底均落在当前阶段，所有任务、节点和资料可追溯', () => {
  for (const at of [now, new Date(2028, 1, 29), new Date(2026, 11, 31)]) {
    const w = deliveryExample(at)
    const [p] = w.projects
    assert.deepEqual(
      readBackup(JSON.stringify(exportBackup(w))),
      JSON.parse(JSON.stringify(w)),
    )
    assert.equal(p.stages.length, 13)
    assert.equal(p.stages[p.stage], '集成联调')
    assert.equal(w.tasks.length, 39)
    assert.equal(p.milestones?.length, 10)
    assert.equal(p.milestones?.filter((m) => m.result === 'accepted').length, 4)
    assert.equal(nextTask(w, p)?.status, 'doing')
    assert.equal(nextTask(w, p)?.due, dateKey(at))
    let last = offsetDate(-85, at)
    for (const stage of p.stageIds!) {
      const plan = p.stagePlans![stage]
      assert.equal(dayGap(plan.start, last), 1)
      const tasks = w.tasks.filter((t) => t.stageId === stage)
      assert.ok(tasks.length)
      for (const t of tasks) {
        assert.equal(t.source, p.id)
        assert.ok(t.due >= plan.start && t.due <= plan.end)
        if (t.milestoneId)
          assert.ok(
            p.milestones?.some(
              (m) => m.id === t.milestoneId && t.stageId === m.stageId,
            ),
          )
        if (t.done) assert.ok(t.completedOn! <= dateKey(at))
      }
      last = plan.end
    }
    for (const [name, link] of Object.entries(w.noteLinks!)) {
      assert.ok(w.notes[name])
      assert.equal(link.projectId, p.id)
      if (link.taskId) assert.ok(w.tasks.some((t) => t.id === link.taskId))
    }
    const full = timeRange([p], 'cycle', 0, at)
    const rows = stageRows(p, full)
    assert.equal(full.end, last)
    assert.equal(full.origin, p.start)
    assert.ok(rows.every((r) => r.bar && r.bar.width > 0))
    const bar = rows[p.stage].bar!
    assert.ok(full.today! > bar.left && full.today! < bar.left + bar.width)
  }
})
test('切换周期正确裁剪时间条，支持缺失交付日、单天、仅有验收日期和多项目', () => {
  const [p] = deliveryExample(now).projects
  const week = timeRange([p], 'week', 0, now)
  assert.equal(week.origin, '2026-12-28')
  assert.equal(week.end, '2027-01-03')
  assert.equal(position('2027-01-04', week), null)
  assert.deepEqual(stageRows(p, week)[7].bar, { left: 0, width: 100 })
  const month = timeRange([p], 'month', 1, new Date(2028, 0, 1))
  assert.equal(month.end, '2028-02-29')
  assert.equal(month.today, null)
  const single = {
    ...p,
    stagePlans: undefined,
    stageIds: undefined,
    start: '2028-02-29',
    due: '',
    milestones: [],
    stages: ['启动'],
    stage: 0,
  }
  assert.equal(stageRows(single, month)[0].bar, null)
  const oneDay = { ...single, due: single.start }
  assert.equal(stageRows(oneDay, month)[0].bar?.width, 100 / 29)
  const onlyGate = {
    ...single,
    milestones: [{ ...p.milestones![0], due: '2028-03-02' }],
  }
  assert.equal(stageRows(onlyGate, month)[0].bar?.width, 100 / 29)
  assert.equal(timeRange([p, onlyGate], 'cycle', 0, now).end, '2028-03-02')
})
test('删除专注中的任务只解绑任务，撤销恢复关联并保留已结算时间，不重启计时', () => {
  const w = deliveryExample(now),
    p = w.projects[0],
    task = nextTask(w, p)!
  task.goalId = 'goal'
  w.goals = [{ id: 'goal', name: '联调修复', autoProgress: true, pct: 50 }]
  w.tasks[0].goalId = 'goal'
  w.timer = {
    ...w.timer,
    phase: 'running',
    taskId: task.id,
    source: p.id,
    started: +now - 70000,
  }
  const before = structuredClone(w)
  const { data, undo } = removeTask(w, task.id, +now)!
  assert.deepEqual(w, before)
  assert.deepEqual(workspaceSchema.parse(data), data)
  assert.equal(data.tasks.length, w.tasks.length - 1)
  assert.ok(!data.tasks.find((t) => t.id === task.id))
  assert.equal(withProgress(data).goals![0].pct, 100)
  assert.deepEqual(data.projects, w.projects)
  assert.equal(data.timer.phase, 'idle')
  assert.equal(data.timer.taskId, undefined)
  assert.equal(data.sessions.length, w.sessions.length + 1)
  assert.equal(data.sessions.at(-1)?.end, +now)
  assert.equal(data.sessions.at(-1)?.source, p.id)
  assert.ok(!data.sessions.some((s) => s.taskId === task.id))
  assert.ok(
    Object.values(data.noteLinks!).every(
      (n) => !n.taskId && n.projectId === p.id,
    ),
  )
  assert.deepEqual(data.notes, w.notes)
  assert.deepEqual(data.reports, w.reports)
  const later = { ...withProgress(data), dark: true }
  const restored = withProgress(undo(later))
  assert.equal(restored.dark, true)
  assert.equal(restored.goals![0].pct, 50)
  assert.deepEqual(restored.tasks, w.tasks)
  assert.deepEqual(restored.noteLinks, w.noteLinks)
  assert.equal(restored.timer.phase, 'idle')
  assert.equal(restored.sessions.at(-1)?.taskId, task.id)
  const refreshed = structuredClone(data)
  assert.equal(undo(refreshed), refreshed)
})
test('删除重复任务不会生成下一次，不动同名事项、其他计时或已完成记录', () => {
  const w = deliveryExample(now)
  const task = w.tasks[0]
  const pending = {
    ...task,
    id: 'repeat',
    done: false,
    repeat: 'daily' as const,
    completedOn: undefined,
  }
  w.tasks.push(pending)
  w.timer = {
    ...w.timer,
    taskId: w.tasks.find((t) => t.status === 'doing' && !t.done)!.id,
    phase: 'paused',
  }
  const { data } = removeTask(w, pending.id, +now)!
  assert.equal(data.timer, w.timer)
  assert.ok(data.tasks.includes(task))
  assert.ok(!data.tasks.some((t) => t.repeat))
  assert.equal(removeTask(data, pending.id, +now), undefined)
  const stopped = removeTask(data, data.timer.taskId!, +now)!.data
  assert.equal(stopped.timer.phase, 'idle')
  assert.equal(stopped.timer.taskId, undefined)
  assert.equal(stopped.sessions.length, w.sessions.length)
  assert.equal(
    removeTask(stopped, task.id, +now)!.data.tasks.length,
    stopped.tasks.length - 1,
  )
  w.projects[0].archived = true
  assert.equal(removeTask(w, task.id, +now), undefined)
})
test('跨端删除与别处编辑或新建笔记绑定冲突时暂停，独立改动可合并', () => {
  const base = deliveryExample(now)
  const t = base.tasks[1]
  const mine = removeTask(base, t.id, +now)!.data
  const remote = structuredClone(base)
  assert.deepEqual(applyChanges(base, changes(base, mine)), mine)
  remote.tasks[2].title = '单独修改'
  assert.equal(merge(base, mine, remote)?.tasks[1].title, '单独修改')
  remote.noteLinks!.extra = { projectId: t.source, taskId: t.id }
  assert.equal(merge(base, mine, remote), null)
  assert.equal(merge(base, remote, mine), null)
  delete remote.noteLinks!.extra
  remote.tasks[1].title = '同一记录已改'
  assert.equal(merge(base, mine, remote), null)
})
