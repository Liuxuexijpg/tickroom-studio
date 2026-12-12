import test from 'node:test'
import assert from 'node:assert/strict'
import { initialWorkspace } from '../src/domain/seed.ts'
import {
  changeTaskStatus,
  matchesView,
  taskGroup,
  taskList,
} from '../src/domain/taskList.ts'

test('任务期限按自然日分组，无排期和完成记录单独显示', () => {
  const task = initialWorkspace().tasks[1]
  const today = '2027-01-01'
  assert.deepEqual(
    ['2026-12-31', today, '2027-01-02', ''].map((due) =>
      taskGroup({ ...task, done: false, due }, today),
    ),
    ['overdue', 'today', 'upcoming', 'unscheduled'],
  )
  assert.equal(
    taskGroup({ ...task, done: true, due: '2026-12-31' }, today),
    'completed',
  )
})

test('同名任务按项目、阶段和事项类型筛选，归档项目不出现在候选中', () => {
  const w = initialWorkspace(),
    [a, b, c] = w.projects
  c.archived = true
  w.tasks = [a, b, c].map((p, i) => ({
    ...w.tasks[1],
    id: 'case' + i,
    title: '接口评审',
    source: p.id,
    stageId: 'legacy-0',
    itemType: 'requirement',
  }))
  assert.deepEqual(
    taskList(w, '', '', '接口评审')
      .map((r) => r.projectId)
      .sort(),
    [a.id, b.id].sort(),
  )
  assert.equal(taskList(w, b.id, 'requirement', '接口评审')[0].task.id, 'case1')
  assert.equal(taskList(w, a.id, 'test', '接口评审').length, 0)
  assert.equal(taskList(w, '', '', a.stages[0])[0].stage, a.stages[0])
  assert.equal(taskList(w, c.id, '', '').length, 0)
})

test('快捷更新执行状态只作用于指定的未完成任务', () => {
  const w = initialWorkspace(),
    task = w.tasks.find((t) => !t.done && t.source === w.projects[0].id)!
  const result = changeTaskStatus(w, task.id, 'waiting')
  const changed = result.tasks.find((t) => t.id === task.id)!
  assert.ok(matchesView(changed, 'waiting'))
  assert.ok(matchesView(changed, 'open'))
  assert.ok(!matchesView(changed, 'done'))
  assert.equal(
    result.tasks.find((t) => t.id !== task.id),
    w.tasks.find((t) => t.id !== task.id),
  )
  changed.done = true
  assert.equal(changeTaskStatus(result, task.id, 'doing'), result)
  w.projects[0].archived = true
  assert.equal(changeTaskStatus(w, task.id, 'doing'), w)
})
