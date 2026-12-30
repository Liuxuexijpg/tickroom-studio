import { test } from 'node:test'
import assert from 'node:assert/strict'
import { delayPlan, delayKeys, applyDelay } from '../src/domain/stageDelay.ts'
import { deliveryExample } from '../src/domain/deliveryExample.ts'
import { invalidDeliveryChange } from '../src/domain/compatibility.ts'
import { readBackup, exportBackup } from '../src/domain/backup.ts'
import { newRef } from '../src/domain/continuity.ts'
import {
  readForAssistant,
  acceptProposal,
  describeProposal,
} from '../src/domain/agentWorkspace.ts'
import { parseTool, type Proposal } from '../src/domain/agent.ts'
import { askAssistant } from '../src/domain/proposals.ts'
import { currentValues } from '../src/domain/operations.ts'
import { changes, applyChanges, same } from '../src/domain/cloud.ts'
import { removeTask } from '../src/domain/taskList.ts'
import { offsetDate } from '../src/domain/dates.ts'
import { postponements } from '../src/domain/steps.ts'
const date = new Date('2027-03-01T14:00:00')
const now = date.getTime()
const day = (days: number) => offsetDate(days, date)
const w = deliveryExample(date)
const p = w.projects[0]
const stageId = p.stageIds![p.stage]
const id = p.id
const plan = delayPlan(w, id, stageId, 3)
const task = plan.affected.find(
  (t) => t.status !== 'waiting' && !t.repeat && t.due,
)!
test('联动顺延需要已有阶段排期，不改交付日、评审结论、已完成或重复任务，支持撤回', () => {
  assert.throws(() => delayPlan(w, id, 'step-2', 5))
  assert.throws(() => delayPlan(w, id, stageId, 0))
  const withRepeat = {
    ...w,
    tasks: [...w.tasks, { ...task, id: 'weekly', repeat: 'weekly' as const }],
  }
  const plan = delayPlan(withRepeat, id, stageId, 3)
  const { data, undo, matches } = applyDelay(
    withRepeat,
    plan,
    delayKeys(plan),
    '',
    day(0),
  )
  assert.equal(data.projects[0].due, p.due)
  assert.equal(
    data.projects[0].stagePlans![stageId].start,
    p.stagePlans![stageId].start,
  )
  assert.equal(data.projects[0].stagePlans![stageId].end, day(8))
  assert.equal(data.projects[0].stagePlans!['step-9'].start, day(9))
  assert.equal(data.tasks.at(-1)?.due, task.due)
  assert.ok(
    data.tasks.filter((t) => t.done).every((t) => withRepeat.tasks.includes(t)),
  )
  assert.ok(
    data.projects[0]
      .milestones!.filter((m) => m.result !== 'pending')
      .every((m) => p.milestones!.includes(m)),
  )
  assert.equal(invalidDeliveryChange(withRepeat, data), false)
  assert.ok(matches(data))
  assert.ok(!matches(withRepeat))
  assert.equal(postponements(data.tasks.find((t) => t.id === task.id)!), 1)
  const back = undo(data, day(0))
  assert.equal(back.tasks.find((t) => t.id === task.id)?.due, task.due)
  assert.ok(same(back.projects[0], p))
  assert.equal(postponements(back.tasks.find((t) => t.id === task.id)!), 0)
  const changed = { ...data, projects: [{ ...data.projects[0], name: '改名' }] }
  assert.equal(undo(changed), changed)
  assert.throws(() => applyDelay(changed, plan, delayKeys(plan), '', day(0)))
})
test('单独顺延交付日需说明，撤销向历史追加反向变更；已签收禁止调整', () => {
  const keys = ['stage:' + stageId, 'delivery:' + id]
  assert.throws(() => applyDelay(w, plan, keys, '', day(0)))
  const { data, undo } = applyDelay(w, plan, keys, '外部联调延后', day(0))
  assert.equal(data.projects[0].due, day(47))
  assert.equal(data.projects[0].dueChanges?.length, 1)
  assert.equal(data.tasks.find((t) => t.id === task.id)?.due, task.due)
  assert.equal(invalidDeliveryChange(w, data), false)
  const back = undo(data, day(0))
  assert.equal(back.projects[0].dueChanges?.length, 2)
  assert.equal(invalidDeliveryChange(data, back), false)
  const signed = {
    ...p,
    receipts: [
      {
        kind: 'received' as const,
        day: day(0),
        by: '负责人',
        due: p.due,
        delivery: p.delivery,
        evidence: '验收单',
      },
    ],
  }
  assert.throws(() => delayPlan({ ...w, projects: [signed] }, id, stageId, 2))
})
test('AI 风险清单只读工作摘要，拆分、顺延、现场都要确认，检测跨设备变更', () => {
  const privateTask = {
    ...task,
    id: 'secret',
    source: 'life',
    area: 'life' as const,
    due: day(-1),
    title: '秘密生活计划',
  }
  const history = [0, 1, 2].map((n) => ({
    day: day(n - 3),
    from: day(n - 4),
    to: day(n - 3),
    field: 'due' as const,
  }))
  const data = {
    ...w,
    tasks: [
      ...w.tasks,
      privateTask,
      { ...task, id: 'delayed', title: '延迟接口', scheduleHistory: history },
    ],
  }
  const risks = JSON.stringify(
    readForAssistant(data, parseTool('get_risks', {}), now),
  )
  assert.ok(!risks.includes(privateTask.title))
  assert.ok(risks.includes('延迟接口'))
  const delay: Proposal = {
    name: 'propose_delay',
    args: { projectId: id, stageId, days: 3 },
  }
  const preview = describeProposal(w, delay)
  const accepted = acceptProposal(w, delay, 'codex', newRef(), preview, now)
  assert.ok(accepted.matches(applyChanges(w, changes(w, accepted.data))))
  assert.throws(() =>
    acceptProposal(accepted.data, delay, 'codex', newRef(), preview, now),
  )
  const steps = [
    { title: '核对字段样例', minutes: 10 },
    { title: '录入测试记录', minutes: 15 },
  ]
  assert.throws(() =>
    parseTool('propose_split', { taskId: task.id, steps: [] }),
  )
  assert.throws(() =>
    parseTool('propose_delay', {
      projectId: id,
      stageId,
      days: 1,
      due: day(2),
    }),
  )
  const split: Proposal = {
    name: 'propose_split',
    args: { taskId: task.id, steps },
  }
  assert.throws(() =>
    describeProposal(data, {
      name: 'propose_split',
      args: { taskId: privateTask.id, steps },
    }),
  )
  const query = askAssistant(
    w,
    [],
    { scope: 'test', tool: split, client: 'workbuddy' },
    now,
  )
  assert.equal(query.rows[0].state, 'pending')
  const ref = query.rows[0].id
  const saved = acceptProposal(
    w,
    split,
    'workbuddy',
    ref,
    query.rows[0].preview,
    now,
  )
  assert.ok(!saved.matches(w))
  const result = readBackup(JSON.stringify(exportBackup(saved.data, now)))
  assert.ok(saved.matches(result))
  assert.equal(result.tasks.length, w.tasks.length + 2)
  assert.ok(
    result.tasks
      .slice(-2)
      .every(
        (t) =>
          t.parentId === task.id &&
          t.due === task.due &&
          t.stageId === stageId &&
          !t.done,
      ),
  )
  assert.throws(() => describeProposal(result, split))
  const row = result.operations![ref]
  assert.equal(row.client, 'workbuddy')
  assert.equal(row.changes.length, 2)
  const latest = {
    ...result,
    tasks: result.tasks.map((t) =>
      t.id === row.changes[0].key ? { ...t, title: '新标题' } : t,
    ),
  }
  assert.ok(currentValues(latest, row.changes[0])?.includes('新标题'))
  const remove = removeTask(result, task.id, now)!
  assert.ok(remove.data.tasks.every((t) => t.parentId !== task.id))
  assert.equal(remove.undo(remove.data).tasks.at(-1)?.parentId, task.id)
  const handoff: Proposal = {
    name: 'propose_handoff',
    args: {
      projectId: id,
      done: '日志比对已完成',
      pending: '缺样例',
      next: '跟进客户样例',
      taskId: task.id,
    },
  }
  const output = acceptProposal(
    w,
    handoff,
    'codex',
    newRef(),
    describeProposal(w, handoff),
    now,
  )
  assert.ok(output.data.projects[0].returnPoint?.text.includes('缺样例'))
  assert.equal(output.data.projects[0].returnPoint?.next, '跟进客户样例')
})
