import test from 'node:test'
import assert from 'node:assert/strict'
import { deliveryExample } from '../src/domain/deliveryExample.ts'
import { blankWorkspace } from '../src/domain/seed.ts'
import {
  dueInsights,
  putInsight,
  reviewInsight,
  insightContext,
  insightDraft,
  resumeText,
} from '../src/domain/learning.ts'
import { searchWorkspace } from '../src/domain/search.ts'
import { deleteProject } from '../src/domain/workflow.ts'
import { removeTask } from '../src/domain/taskList.ts'
import { changes, applyChanges, merge } from '../src/domain/cloud.ts'
import {
  readBackup,
  exportBackup,
  workspaceSchema,
} from '../src/domain/backup.ts'
import { agendaEntries } from '../src/domain/agenda.ts'
import { reportText } from '../src/features/reports/reports.ts'

test('随手记按计划复习，可搜索复习记录，不创建假任务或触发交付保护', () => {
  const w = deliveryExample(new Date('2026-12-29T12:00:00'))
  const i = w.insights![0]
  assert.equal(dueInsights(w, '2026-12-28').length, 0)
  assert.equal(dueInsights(w, '2026-12-30').length, 1)
  assert.equal(agendaEntries(w).filter((r) => r.kind === 'insight').length, 1)
  const next = reviewInsight(i, '复习校验词', '2027-01-01', '2026-12-29')
  const result = putInsight(w, next, i)
  assert.equal(result.tasks, w.tasks)
  assert.equal(putInsight(result, next, i), result)
  assert.equal(dueInsights(result, '2026-12-30').length, 0)
  assert.equal(searchWorkspace(result, '复习校验词')[0]?.id, i.id)
  assert.throws(() => reviewInsight(i, '   '))
  assert.throws(() => reviewInsight(i, '已学习', '2026-12-20', '2026-12-22'))
  assert.equal(reviewInsight(i, '先暂存').reviewOn, undefined)
  const cloud = applyChanges(w, changes(w, result))
  assert.deepEqual(cloud.insights, result.insights)
  assert.deepEqual(
    readBackup(JSON.stringify(exportBackup(cloud))).insights,
    cloud.insights,
  )
})
test('删除任务或项目仅解除随手记关联，撤销恢复，双端修改需要仲裁', () => {
  const w = deliveryExample()
  const t = w.tasks[0]
  const i = w.insights![0]
  i.taskId = t.id
  const removed = removeTask(w, t.id, Date.now())!
  assert.equal(removed.data.insights?.[0].taskId, undefined)
  assert.equal(removed.undo(removed.data).insights?.[0].taskId, t.id)
  assert.equal(
    deleteProject(w, w.projects[0].id).insights?.[0].projectId,
    undefined,
  )
  assert.equal(
    merge(w, removed.data, putInsight(w, { ...i, text: '调整后的记录' }, i)),
    null,
  )
  assert.equal(
    workspaceSchema.safeParse({ ...w, insights: [i, i] }).success,
    false,
  )
  assert.equal(
    workspaceSchema.safeParse({
      ...w,
      insights: [{ ...i, picture: 'https://example.invalid/file' }],
    }).success,
    false,
  )
  assert.equal(putInsight(blankWorkspace(), i).insights, undefined)
})
test('项目复盘与随手记仅输出显式选择，金额、证据、关联笔记、图像与私人思考不外发', () => {
  const w = deliveryExample()
  const e = w.projects[0].experience!
  e.amount = 'PRIVATE-AMOUNT'
  e.evidence = 'PRIVATE-EVIDENCE'
  e.growth = 'PRIVATE-GROWTH'
  const i = w.insights![0]
  i.text = 'PRIVATE-THOUGHT'
  const safe = resumeText(e)
  assert.ok(safe.includes(e.role!))
  assert.doesNotMatch(safe, /PRIVATE-|星港/)
  assert.deepEqual(insightContext({ ...i, picture: 'PRIVATE-PICTURE' }), {
    原文: i.text,
    背景: i.background,
    已有理解: i.principle,
  })
  for (const type of ['stage', 'weekly', 'daily'] as const)
    assert.doesNotMatch(
      reportText(w, type, false, w.projects[0].id).body,
      /PRIVATE-/,
    )
  assert.equal(
    readBackup(JSON.stringify(exportBackup(w))).projects[0].experience?.amount,
    e.amount,
  )
  assert.throws(() => insightDraft('{"question":"x"}'))
  assert.deepEqual(
    insightDraft(
      '{"principle":"原则","question":"问题","action":"行动","link":"X"}',
    ),
    { principle: '原则', question: '问题', action: '行动' },
  )
})
