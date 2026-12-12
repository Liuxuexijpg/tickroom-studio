import assert from 'node:assert/strict'
import test from 'node:test'
import { initialWorkspace } from '../src/domain/seed.ts'
import { searchWorkspace } from '../src/domain/search.ts'
import { byDeadline, matchesView, replaceTask } from '../src/domain/taskList.ts'
import { areaTimes, finishSegment, minutesFor } from '../src/domain/focus.ts'
import { deliveries } from '../src/domain/selectors.ts'

test('快速查找按名称匹配优先，支持笔记正文、任务说明、节点交付物，隔离归档项目', () => {
  const w = initialWorkspace()
  const [project, hidden] = w.projects
  project.name = '交付演练'
  project.milestones = [
    {
      id: 'node',
      title: '联调',
      due: '2026-12-14',
      criteria: '',
      deliverable: '接口记录单',
      result: 'pending',
      record: '',
    },
  ]
  hidden.name = '历史项目'
  hidden.archived = true
  w.tasks = [
    {
      ...w.tasks[0],
      source: project.id,
      title: '演练',
      description: '部署清单',
    },
    { ...w.tasks[1], source: hidden.id, title: '历史任务' },
  ]
  w.notes = { 流程: '具体见演练说明', 技术: 'React 测试' }
  assert.deepEqual(
    searchWorkspace(w, '演练').map((r) => r.kind),
    ['task', 'project', 'milestone', 'note'],
  )
  assert.equal(searchWorkspace(w, '  react ')[0].id, '技术')
  assert.equal(searchWorkspace(w, '部署清单')[0].kind, 'task')
  assert.equal(searchWorkspace(w, '历史').length, 0)
  const node = searchWorkspace(w, '接口记录单')[0]
  assert.equal(node.project, project.id)
  assert.equal(node.id, deliveries(w).find((d) => d.milestoneId)?.milestoneId)
  project.milestones[0].result = 'accepted'
  assert.ok(!deliveries(w).some((d) => d.milestoneId === 'node'))
  assert.deepEqual(searchWorkspace(w, '   '), [])
})

test('待办排序以日期为先，同日先显示可执行任务，已完成任务不进入到期筛选', () => {
  const base = {
    ...initialWorkspace().tasks[0],
    done: false,
    status: 'todo' as const,
  }
  const today = '2027-01-01'
  const tasks = [
    { ...base, id: 'later', due: '2027-01-02', priority: 'high' as const },
    { ...base, id: 'waiting', status: 'waiting' as const, due: today },
    { ...base, id: 'overdue', priority: 'low' as const, due: '2026-12-31' },
    { ...base, id: 'undated', due: '' },
    { ...base, id: 'now', due: today },
  ].sort(byDeadline)
  assert.deepEqual(
    tasks.map((t) => t.id),
    ['overdue', 'now', 'waiting', 'later', 'undated'],
  )
  assert.deepEqual(
    tasks.filter((t) => matchesView(t, 'today', today)).map((t) => t.id),
    ['now', 'waiting'],
  )
  assert.ok(matchesView(tasks[0], 'overdue', today))
  assert.ok(!matchesView({ ...tasks[0], done: true }, 'overdue', today))
})

function duringFocus() {
  const w = initialWorkspace()
  const task = w.tasks.find((t) => !t.done && t.source === w.projects[0].id)!
  const now = +new Date(2026, 11, 12, 12)
  w.timer = {
    source: task.source,
    taskId: task.id,
    started: now - 90000,
    phase: 'running',
    minutes: 25,
    remaining: 1500,
  }
  return { w, task, now }
}

test('结束当前任务记录实际专注时长，其他任务和标题修改不影响计时', () => {
  const { w, task, now } = duringFocus()
  assert.equal(replaceTask(w, { ...task, title: '调整' }, now).timer, w.timer)
  assert.equal(
    replaceTask(
      w,
      { ...w.tasks.find((t) => t.id !== task.id)!, done: true },
      now,
    ).timer,
    w.timer,
  )
  const next = replaceTask(w, { ...task, done: true }, now)
  assert.equal(next.timer.phase, 'idle')
  assert.equal(next.timer.taskId, undefined)
  assert.equal(next.sessions.length, 1)
  assert.equal(next.sessions[0].round, false)
  assert.equal(minutesFor(next, task.source, false, now, task.id), 1.5)
  const paused = finishSegment(w, now, false)
  const done = replaceTask(paused, { ...task, done: true }, now + 30000)
  assert.equal(done.timer.phase, 'idle')
  assert.equal(done.sessions.length, 1)
})

test('任务改归属时结清原项目，原项目笔记保留，已用时间不转移', () => {
  const { w, task, now } = duringFocus()
  w.noteLinks = { 资料: { projectId: task.source, taskId: task.id } }
  const next = replaceTask(w, { ...task, source: w.projects[1].id }, now)
  assert.equal(next.timer.phase, 'idle')
  assert.deepEqual(next.noteLinks?.资料, { projectId: task.source })
  assert.equal(minutesFor(next, task.source, false, now), 1.5)
  assert.equal(minutesFor(next, w.projects[1].id, false, now), 0)
})

test('专注统计包含其他学习、学习课题和生活，跨日仅累计当日部分', () => {
  const { w, now } = duringFocus()
  const midnight = +new Date(2026, 11, 12)
  w.sessions = ['study', w.topics[0].id, 'life', 'work'].map((source, i) => ({
    source,
    start: midnight + (i - 1) * 60000,
    end: midnight + (i + 1) * 60000,
    round: false,
  }))
  assert.deepEqual(areaTimes(w, false, now), { study: 3, life: 2, work: 3.5 })
})
