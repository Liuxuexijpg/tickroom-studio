import { test } from 'node:test'
import assert from 'node:assert/strict'
import { blankWorkspace } from '../src/domain/seed.ts'
import { todayActions, wrapUp, remember, amend } from '../src/domain/day.ts'
import { applyDock, dockSummary } from '../src/domain/dock.ts'
import { removeTask } from '../src/domain/taskList.ts'
import { trackDates } from '../src/domain/scheduling.ts'
import {
  agendaEntries,
  firstAction,
  onCalendar,
  rangeEntries,
} from '../src/domain/agenda.ts'
import { applyChanges, changes, merge, same } from '../src/domain/cloud.ts'
import { readBackup, exportBackup } from '../src/domain/backup.ts'
import { legacyLoss } from '../src/domain/compatibility.ts'
import type { Workspace, Task } from '../src/domain/model.ts'

const day = '2027-03-01',
  now = Date.parse(day + 'T14:00:00')
const task: Task = {
  id: 'one',
  area: 'work',
  source: 'work',
  priority: 'medium',
  title: '交付文档',
  due: '2027-03-05',
  status: 'doing',
  done: false,
}
const w: Workspace = { ...blankWorkspace(), tasks: [task] }
test('排期跟踪不会打断删除撤销或忽略真正的中间修改', () => {
  const op = removeTask(w, task.id, now)!
  const saved = trackDates(w, op.data, day)
  assert.equal(saved, op.data)
  assert.equal(op.undo(saved).tasks[0], task)
  const next = { ...saved, tasks: [{ ...task, id: 'new' }] }
  assert.equal(op.undo(next), next)
})
const review = { best: '记录', stuck: '', next: '待办' }
test('收件箱的收下、重试、转出与多端冲突都不影响已有任务', () => {
  const a = remember(w, 'a', ' 收件内容 ', 1)
  assert.equal(a.tasks.length, 1)
  const old = a.inbox.a
  assert.equal(remember(a, 'a', old.text), a)
  const b = amend(a, 'a', old, '新内容')
  assert.throws(() => amend(b, 'a', old))
  assert.throws(() => remember(w, 'bad', ' '))
  const converted = amend(a, 'a', old)
  assert.equal(merge(a, b, converted), null)
  assert.equal(
    merge(
      a,
      { ...converted, tasks: [task, { ...task, id: 't1' }] },
      { ...converted, tasks: [task, { ...task, id: 't2' }] },
    ),
    null,
  )
  assert.deepEqual(applyChanges(w, changes(w, b)), b)
  assert.deepEqual(
    readBackup(JSON.stringify(exportBackup({ ...b, nowOnly: true }))),
    { ...b, nowOnly: true },
  )
  assert.ok(legacyLoss(b, w))
})
test('明天计划保留原截止日与日历节点；重复规则和后续任务不继承计划', () => {
  const tomorrow = '2027-03-02'
  const a = trackDates(
    w,
    wrapUp(w, [{ task, choice: 'tomorrow' }], day, review, undefined, now),
    day,
  )
  assert.equal(a.tasks[0].plannedFor, tomorrow)
  assert.equal(a.tasks[0].due, task.due)
  assert.equal(a.tasks[0].status, 'todo')
  assert.equal(a.reviews[day].next, review.next)
  assert.equal(firstAction(a, day), undefined)
  assert.equal(firstAction(a, tomorrow)?.id, task.id)
  const days = onCalendar(agendaEntries(a), [tomorrow, task.due])
  assert.equal(days.get(tomorrow)?.[0].planned, true)
  assert.equal(days.get(task.due)?.[0].task?.id, task.id)
  assert.equal(rangeEntries([...days.values()].flat()).length, 1)
  assert.ok(same(applyChanges(w, changes(w, a)), a))
  const repeat = { ...task, repeat: 'daily' as const, plannedFor: day }
  const r = wrapUp(
    { ...w, tasks: [repeat] },
    [{ task: repeat, choice: 'complete' }],
    day,
    review,
    undefined,
    now,
  )
  assert.equal(r.tasks.length, 2)
  assert.equal(r.tasks[1].plannedFor, undefined)
})
test('收工修改等待跟进、截止日和复盘需要原记录一致，跨天及过期批次不生效', () => {
  const waiting = {
    ...task,
    id: 'wait',
    status: 'waiting' as const,
    waiting: { contact: '同事', material: '原件', followUp: day },
  }
  const pair = { ...w, tasks: [task, waiting] }
  assert.equal(todayActions(pair, day).length, 2)
  const next = wrapUp(
    pair,
    [
      { task: waiting, choice: 'follow', date: '2027-03-03' },
      { task, choice: 'due', date: '2027-03-10' },
    ],
    day,
    review,
    undefined,
    now,
  )
  assert.equal(next.tasks[1].waiting?.followUp, '2027-03-03')
  assert.equal(next.tasks[1].due, waiting.due)
  assert.equal(next.tasks[0].due, '2027-03-10')
  assert.throws(() =>
    wrapUp(next, [{ task, choice: 'complete' }], day, review, review, now),
  )
  assert.throws(() =>
    wrapUp(
      pair,
      [{ task: waiting, choice: 'complete' }],
      day,
      review,
      undefined,
      now,
    ),
  )
  assert.throws(() => wrapUp(pair, [], '2027-03-02', review, undefined, now))
  assert.equal(pair.tasks[0].done, false)
})
test('托盘快览隐藏时不带标题；重复操作、无关任务和已更改的行不会触发动作', () => {
  assert.deepEqual(dockSummary(w, true, day), {
    count: 1,
    inbox: 0,
    hidden: true,
    items: [],
  })
  const item = dockSummary(w, false, day).items[0]
  const start = applyDock(w, { kind: 'timer', item }, now)
  assert.equal(start.timer.phase, 'running')
  assert.throws(() => applyDock(start, { kind: 'timer', item }, now))
  assert.throws(() =>
    applyDock(w, { kind: 'finish', item: { ...item, title: '另一项' } }, now),
  )
  const latest = dockSummary(start, false, day).items[0]
  const done = applyDock(start, { kind: 'finish', item: latest }, now + 70000)
  assert.equal(done.timer.phase, 'idle')
  assert.equal(done.sessions.length, 1)
  assert.equal(done.tasks[0].done, true)
  assert.throws(() => applyDock(done, { kind: 'finish', item }, now))
})
