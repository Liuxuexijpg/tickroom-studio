import test from 'node:test'
import assert from 'node:assert/strict'
import { deliveryExample } from '../src/domain/deliveryExample.ts'
import { initialWorkspace } from '../src/domain/seed.ts'
import {
  projectStep,
  progressText,
  projectFacts,
} from '../src/domain/selectors.ts'
import {
  followDate,
  pendingFollowUps,
  followLabel,
} from '../src/domain/waiting.ts'
import {
  changeTaskStatus,
  replaceTask,
  receiveMaterial,
  taskList,
} from '../src/domain/taskList.ts'
import { reportText } from '../src/features/reports/reports.ts'
import { searchWorkspace } from '../src/domain/search.ts'
import {
  exportBackup,
  readBackup,
  workspaceSchema,
} from '../src/domain/backup.ts'
import {
  agendaEntries,
  onCalendar,
  rangeEntries,
  followOnly,
} from '../src/domain/agenda.ts'
import { merge } from '../src/domain/cloud.ts'
import { taskDraft } from '../src/features/ai/drafts.ts'

const at = new Date('2026-12-31T12:00:00')
// Keep the original independent-task fixture for manual waits. Linked work has its own tests.
function manualHandoff() {
  const w = deliveryExample(at)
  for (const t of w.tasks)
    if (t.dependencyHold) {
      t.status = t.dependencyHold
      delete t.dependsOn
      delete t.dependencyHold
    }
  return w
}
test('X04 联调修复影响本阶段，三个等待不跨阶段，样单收回和回归可独立推进', () => {
  let w = manualHandoff()
  const p = w.projects[0]
  const original = structuredClone(p)
  const result = projectStep(w, p, '2026-12-31')
  assert.deepEqual(projectFacts(w, p), {
    manual: '62%',
    stage: '3/7',
    accepted: '4/10',
  })
  assert.match(result.title, /修复出库/)
  assert.equal(result.node?.title, '联调复验')
  assert.equal(result.node?.due, '2027-01-05')
  w = replaceTask(
    w,
    { ...result.task!, done: true, completedOn: '2026-12-31' },
    +at,
  )
  assert.deepEqual(projectFacts(w, p), {
    manual: '62%',
    stage: '4/7',
    accepted: '4/10',
  })
  for (const t of w.tasks.filter(
    (t) => t.stageId === result.current.id && !t.done,
  ))
    w = changeTaskStatus(w, t.id, 'waiting')
  const blocked = projectStep(w, p, '2026-12-31')
  assert.equal(blocked.title, '查看 3 项等待')
  assert.equal(blocked.task, undefined)
  assert.equal(blocked.follow, undefined)
  assert.equal(pendingFollowUps(w, '2026-12-31').length, 0)
  const tomorrow = projectStep(w, p, '2027-01-01')
  assert.equal(tomorrow.follow?.waiting?.contact, 'ERP 团队')
  assert.equal(tomorrow.waiting.length, 3)
  const sample = tomorrow.follow!
  const report = reportText(w, 'stage', false, p.id)
  assert.ok(report.body.includes(progressText(w, p)))
  assert.match(report.body, /联调复验.*待整改/)
  assert.match(report.body, /异常样单.*2027-01-01.*截止 2027-01-02/)
  const resolved = receiveMaterial(w, sample)
  assert.equal(receiveMaterial(resolved, sample), resolved)
  const received = resolved.tasks.find((t) => t.id === sample.id)!
  assert.equal(received.due, sample.due)
  assert.equal(received.done, false)
  assert.equal(received.status, 'doing')
  assert.equal(followDate(received), '')
  assert.deepEqual(received.waiting, sample.waiting)
  assert.equal(pendingFollowUps(resolved, '2027-01-10').length, 0)
  const check = w.tasks.find((t) => t.title === '验证重试与补偿链路')!
  const verified = changeTaskStatus(
    replaceTask(resolved, { ...received, done: true }, +at),
    check.id,
    'doing',
  )
  assert.equal(projectStep(verified, p).task?.id, check.id)
  assert.deepEqual(verified.projects[0], original)
  const all = {
    ...w,
    tasks: w.tasks.map((t) =>
      t.stageId === result.current.id ? { ...t, done: true } : t,
    ),
  }
  assert.match(projectStep(all, p).title, /核对验收 · 联调复验/)
})
test('跟进活动同日计一次，跨日分别显示，搜索与报告保留材料，不继承到下次重复', () => {
  const w = deliveryExample(at)
  const t = w.tasks.find((t) => t.status === 'waiting')!
  t.waiting!.material = 'A1-联试数据'
  const follow = '2027-01-01',
    due = t.due
  const rows = () => agendaEntries(w).filter((x) => x.id === t.id)
  assert.equal(rows().length, 1)
  const grid = onCalendar(rows(), [follow, due])
  assert.ok(followOnly(grid.get(follow)![0]))
  assert.equal(grid.get(follow)?.length, 1)
  assert.equal(grid.get(due)?.length, 1)
  assert.equal(rangeEntries([...grid.values()].flat()).length, 1)
  assert.equal(taskList(w, '', '', '联试数据').length, 1)
  assert.equal(searchWorkspace(w, '联试数据').length, 1)
  assert.equal(followLabel(t, due), '跟进已过期 1 天')
  t.waiting!.followUp = due
  assert.equal(onCalendar(rows(), [due]).get(due)?.length, 1)
  t.repeat = 'daily'
  const next = replaceTask(w, { ...t, done: true }, +at)
  assert.equal(next.tasks.at(-1)?.waiting, undefined)
  t.waiting!.followUp = null
  assert.equal(followLabel(t, due), '暂不提醒')
  assert.equal(pendingFollowUps(w, due).length, 0)
  t.waiting!.followUp = '2026-02-29'
  assert.equal(workspaceSchema.safeParse(w).success, false)
})
test('旧备份、冲突、进行中计时优先与等待自动停表', () => {
  const old = readBackup(JSON.stringify(exportBackup(initialWorkspace())))
  assert.ok(old.tasks.some((t) => t.status === 'waiting' && !t.waiting))
  assert.equal(projectFacts(old, old.projects[0]).stage, '暂无任务')
  assert.equal(projectFacts(old, old.projects[0]).accepted, '未设节点')
  const w = manualHandoff()
  const t = w.tasks.find((t) => t.status === 'waiting')!
  const alternate = structuredClone(w)
  alternate.tasks.find((item) => item.id === t.id)!.waiting!.contact = '已改'
  assert.equal(merge(w, alternate, receiveMaterial(w, t)), null)
  const next = w.tasks.find((t) => t.title === '验证重试与补偿链路')!
  w.timer = {
    source: next.source,
    taskId: next.id,
    started: Date.now() - 10000,
    phase: 'running',
    minutes: 25,
    remaining: 1500,
  }
  assert.equal(projectStep(w, w.projects[0]).task?.id, next.id)
  const stopped = changeTaskStatus(w, next.id, 'waiting')
  assert.equal(stopped.timer.phase, 'idle')
  assert.equal(stopped.timer.taskId, undefined)
  assert.equal(stopped.sessions.at(-1)?.taskId, next.id)
  assert.deepEqual(
    taskDraft(
      '{"title":"等答复","waiting":true,"contact":"甲","followUp":"2027-01-01"}',
    ).waiting,
    { contact: '甲', material: '', followUp: '2027-01-01' },
  )
  assert.throws(() =>
    taskDraft('{"title":"等答复","waiting":true,"followUp":"2027-02-29"}'),
  )
})
