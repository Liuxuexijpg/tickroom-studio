import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  changePin,
  saveTemplate,
  closeStage,
  registerVersion,
  compareVersions,
} from '../src/domain/projectFlow.ts'
import { deliveryExample } from '../src/domain/deliveryExample.ts'
import {
  reconcile,
  canComplete,
  downstream,
  dependencyIssue,
} from '../src/domain/dependencies.ts'
import { removeTask, replaceTask } from '../src/domain/taskList.ts'
import { initialWorkspace } from '../src/domain/seed.ts'
import { workspaceSchema } from '../src/domain/backup.ts'
import { changes, applyChanges, same, merge } from '../src/domain/cloud.ts'
import { invalidDeliveryChange } from '../src/domain/compatibility.ts'
import { review } from '../src/domain/delivery.ts'
import { dateKey } from '../src/domain/dates.ts'
import { projectOrder } from '../src/domain/selectors.ts'
const w = deliveryExample()
const p = w.projects[0]
const task = (query: string) => w.tasks.find((t) => t.title.startsWith(query))!
const fix = task('修复出库'),
  sample = task('等 ERP'),
  check = task('验证重试')
test('联调解锁需满足两个条件，重新打开前置会重新阻塞并结算计时，人工跟进保留', () => {
  const mark = (id: string) =>
    w.tasks.map((t) => (t.id === id ? { ...t, done: true } : t))
  const first = reconcile({ ...w, tasks: mark(fix.id) })
  assert.ok(!canComplete(first, check))
  assert.equal(replaceTask(first, { ...check, done: true }, Date.now()), first)
  const next = reconcile(
    replaceTask(first, { ...sample, done: true }, Date.now()),
  )
  assert.equal(next.tasks.find((t) => t.id === check.id)?.status, 'todo')
  assert.equal(downstream(w, sample.id).length, 3)
  assert.ok(same(applyChanges(w, changes(w, next)), next))
  const now = Date.now()
  const paused = reconcile(
    {
      ...next,
      timer: {
        ...next.timer,
        taskId: check.id,
        source: p.id,
        started: now - 120000,
        phase: 'running',
      },
      tasks: next.tasks.map((t) => (t.id === sample.id ? sample : t)),
    },
    now,
  )
  assert.equal(paused.timer.phase, 'idle')
  assert.equal(paused.timer.taskId, undefined)
  assert.equal(paused.sessions.at(-1)?.taskId, check.id)
  assert.equal(
    paused.tasks.find((t) => t.id === check.id)?.dependencyHold,
    'todo',
  )
  const manual = {
    ...check,
    dependencyHold: undefined,
    waiting: sample.waiting,
  }
  assert.equal(
    reconcile({
      ...next,
      tasks: next.tasks.map((t) => (t.id === check.id ? manual : t)),
    }).tasks.find((t) => t.id === check.id)?.status,
    'waiting',
  )
  const second = reconcile({ ...w, tasks: mark(sample.id) })
  const both = merge(w, first, second)
  assert.equal(both?.tasks.find((t) => t.id === check.id)?.status, 'todo')
})
test('跨项目依赖阻止循环，删除前置并撤销保持引用；禁止生活和重复任务作为前置', () => {
  const before = initialWorkspace()
  const a = before.tasks[1],
    b = before.tasks[2]
  const data = reconcile({
    ...before,
    tasks: before.tasks.map((t) =>
      t === b ? { ...t, status: 'doing' as const, dependsOn: [a.id] } : t,
    ),
  })
  assert.equal(data.tasks[2].status, 'waiting')
  assert.equal(downstream(data, a.id)[0].source, b.source)
  const cyclic = data.tasks.map((t) =>
    t.id === a.id ? { ...a, dependsOn: [b.id] } : t,
  )
  assert.match(dependencyIssue(cyclic), /循环/)
  assert.equal(
    workspaceSchema.safeParse({ ...data, tasks: cyclic }).success,
    false,
  )
  assert.ok(
    dependencyIssue([
      { ...a, dependsOn: [b.id] },
      { ...b, area: 'life' },
    ]),
  )
  assert.ok(
    dependencyIssue([
      { ...a, dependsOn: [b.id] },
      { ...b, repeat: 'weekly' },
    ]),
  )
  const op = removeTask(data, a.id, Date.now())!
  assert.equal(op.data.tasks.find((t) => t.id === b.id)?.status, 'doing')
  assert.equal(op.undo(op.data).tasks[2].dependencyHold, 'doing')
  assert.ok(!canComplete(data, data.tasks[2]))
})
test('重点上限、仅导出阶段结构和选择性阶段移交', () => {
  let data = initialWorkspace()
  data.projects = [...data.projects, { ...p, id: 'p4' }]
  for (const id of ['p1', 'p3', 'p4']) data = changePin(data, id, true)
  assert.throws(() => changePin(data, 'p2', true))
  assert.equal(data.projects.slice().sort(projectOrder).at(-1)?.id, 'p2')
  data = saveTemplate(data, 'custom-safe', '合同实施', p.stages)
  assert.deepEqual(Object.keys(data.templates!['custom-safe']).sort(), [
    'name',
    'stages',
  ])
  assert.throws(() => saveTemplate(data, 'second', '合同实施', p.stages))
  const tasks = w.tasks.filter(
    (t) => t.stageId === p.stageIds![p.stage] && !t.done,
  )
  const op = closeStage(w, p, tasks, [check.id], '保留联调节点继续核验')
  assert.ok(op.matches(applyChanges(w, changes(w, op.data))))
  assert.equal(
    op.data.tasks.find((t) => t.id === check.id)?.stageId,
    p.stageIds![p.stage + 1],
  )
  assert.equal(
    op.data.tasks.find((t) => t.id === sample.id)?.stageId,
    sample.stageId,
  )
  assert.equal(op.data.projects[0].progress, p.progress)
  assert.equal(op.data.projects[0].milestones, p.milestones)
  assert.equal(invalidDeliveryChange(w, op.data), false)
  assert.equal(invalidDeliveryChange(op.data, w), true)
  assert.throws(() => closeStage(op.data, p, tasks, [], '重复处理'))
})
test('交付版本差异、退回说明和定稿由节点把关。变更正式结论保留历史', () => {
  const m = p.milestones!.find((m) => m.versions?.length)!
  const [a, b] = m.versions!
  assert.ok(compareVersions(a, b).find((x) => x.field === 'materials')?.changed)
  assert.throws(() =>
    registerVersion(w, p, m.id, {
      ...b,
      id: 'z',
      label: 'V3',
      result: 'revision',
      reason: '',
    }),
  )
  assert.throws(() =>
    registerVersion(w, p, m.id, {
      ...b,
      id: 'z',
      label: 'V3',
      result: 'accepted',
      reviewer: '甲',
      final: true,
    }),
  )
  const v = { ...b, id: 'z', label: 'V2', changes: '验证回执' }
  const result = registerVersion(w, p, m.id, v)
  assert.ok(result.matches(applyChanges(w, changes(w, result.data))))
  assert.equal(invalidDeliveryChange(result.data, w), true)
  assert.equal(invalidDeliveryChange(w, result.data), false)
  const done = {
    ...w,
    projects: [{ ...p, milestones: [{ ...m, result: 'accepted' as const }] }],
    tasks: w.tasks.map((t) => ({ ...t, done: true })),
  }
  const final = {
    ...v,
    day: dateKey(),
    result: 'accepted' as const,
    reviewer: '甲',
    final: true,
  }
  const stored = registerVersion(done, done.projects[0], m.id, final).data
  assert.throws(() =>
    registerVersion(stored, stored.projects[0], m.id, {
      ...v,
      id: 'new',
      label: 'V4',
    }),
  )
  assert.equal(invalidDeliveryChange(done, stored), false)
  const tampered = structuredClone(stored)
  tampered.projects[0].milestones![0].versions!.push({
    ...v,
    id: 'extra',
    label: 'V5',
  })
  assert.equal(invalidDeliveryChange(stored, tampered), true)
  assert.equal(workspaceSchema.safeParse(tampered).success, false)
  const failed = structuredClone(result.data)
  Object.assign(
    failed.projects[0]
      .milestones!.find((n) => n.id === m.id)!
      .versions!.at(-1)!,
    { ...final },
  )
  assert.equal(invalidDeliveryChange(w, failed), true)
  const node = stored.projects[0].milestones![0]
  assert.equal(
    review(node, { ...node, versions: undefined }, []).versions!.length,
    3,
  )
})
