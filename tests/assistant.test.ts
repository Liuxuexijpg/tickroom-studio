import { test } from 'node:test'
import assert from 'node:assert/strict'
import { initialWorkspace } from '../src/domain/seed.ts'
import { dateKey, offsetDate } from '../src/domain/dates.ts'
import {
  parseTool,
  toolList,
  type AssistantCall,
  type Proposal,
} from '../src/domain/agent.ts'
import { askAssistant, liveSuggestion } from '../src/domain/proposals.ts'
import {
  readForAssistant,
  acceptProposal,
  describeProposal,
} from '../src/domain/agentWorkspace.ts'
import {
  newRef,
  recordWork,
  saveReturnPoint,
} from '../src/domain/continuity.ts'

const day = dateKey()
const scope = '1'.repeat(64)
const request: Proposal = {
  name: 'propose_task',
  args: { projectId: 'p1', title: '整理演示环境', due: day, priority: 'high' },
}
const input: AssistantCall = { client: 'codex', tool: request, scope }

test('助手工具声明可转 JSON Schema，只允许白名单参数、合法日期和有限的专注建议', () => {
  const list = toolList()
  assert.equal(list.length, 13)
  assert.equal(list.filter((t) => !t.annotations.readOnlyHint).length, 7)
  for (const t of list) assert.equal(t.inputSchema.additionalProperties, false)
  assert.deepEqual(parseTool(request.name, request.args), request)
  for (const [name, args] of [
    ['get_today', { path: 'file' }],
    ['get_today', { offset: -1 }],
    ['__proto__', {}],
    ['write_note', {}],
    ['propose_task', { title: '任务', due: '2026-02-31' }],
    ['propose_task', { title: '换\n行' }],
    ['propose_focus', { taskId: '2', minutes: 0 }],
    ['propose_project', { projectId: 'p1', progress: 110 }],
    [
      'propose_work',
      {
        title: '写入工作',
        summary: '内容',
        minutes: 5,
        mark: 'done',
        taskData: 'x',
      },
    ],
  ])
    assert.throws(() => parseTool(name, args))
})
test('读接口不返回学习、生活、归档项目、内部笔记、项目复盘或未选择的任务详情', () => {
  const w = initialWorkspace()
  w.projects[1].archived = true
  w.projects[0].name = '客户官网交付 密码=samplePrivateValue'
  w.projects[0].experience = { action: 'privateNotes' }
  w.notes['privateNotes'] = 'privateNotes'
  const job = w.tasks.find((t) => t.id === '2')!
  Object.assign(job, { description: 'privateNotes', waiting: undefined })
  const reads = [
    readForAssistant(w, { name: 'get_today', args: {} }),
    readForAssistant(w, { name: 'list_projects', args: {} }),
    readForAssistant(w, { name: 'get_project', args: { projectId: 'p1' } }),
    readForAssistant(w, { name: 'get_weekly_report', args: {} }),
  ]
  const text = JSON.stringify(reads)
  assert.ok(text.includes(job.title))
  for (const denied of [
    'privateNotes',
    'samplePrivateValue',
    'Tauri',
    '给妈妈打电话',
    '交物业费',
    'RAG',
    '数据看板 v2',
    '接口文档',
  ])
    assert.ok(!text.includes(denied), denied)
  assert.throws(() =>
    readForAssistant(w, { name: 'get_project', args: { projectId: 'p2' } }),
  )
  const misc = readForAssistant(w, {
    name: 'get_project',
    args: { projectId: 'work' },
  })
  assert.ok(JSON.stringify(misc).includes('给新人开测试账号'))
})
test('建议仅保留在当前工作区、当日、同一客户端的队列中，重试不重复建立任务', () => {
  const w = initialWorkspace()
  const before = structuredClone(w)
  const first = askAssistant(w, [], input)
  const item = first.rows[0]
  assert.equal(item.state, 'pending')
  const duplicate = askAssistant(w, first.rows, input)
  assert.deepEqual(duplicate.answer, first.answer)
  assert.equal(first.rows.length, 1)
  const check: AssistantCall = {
    ...input,
    tool: { name: 'get_proposal', args: { id: item.id } },
  }
  assert.throws(() =>
    askAssistant(w, first.rows, { ...check, client: 'workbuddy' }),
  )
  assert.throws(() =>
    askAssistant(w, first.rows, { ...check, scope: '2'.repeat(64) }),
  )
  assert.ok(!liveSuggestion(item, Date.parse(offsetDate(1) + 'T01:00:00')))
  assert.deepEqual(w, before)
  const committed = acceptProposal(
    w,
    item.proposal,
    item.client,
    item.id,
    item.preview,
  )
  assert.ok(committed.matches(committed.data))
  assert.equal(committed.data.tasks.at(-1)?.id, item.id)
  assert.throws(() =>
    acceptProposal(
      committed.data,
      item.proposal,
      item.client,
      item.id,
      item.preview,
    ),
  )
  const result = askAssistant(
    committed.data,
    [{ ...item, state: 'applied' }],
    check,
  )
  assert.ok(JSON.stringify(result.answer).includes('applied'))
})
test('写建议复核原任务、项目和计时状态，拒绝改变归属与完成其他领域任务', () => {
  const w = initialWorkspace()
  const proposal: Proposal = {
    name: 'propose_work',
    args: {
      projectId: 'p1',
      taskId: '2',
      title: '确认联调',
      summary: '处理了网关与回执',
      mark: 'done',
      minutes: 25,
    },
  }
  const preview = describeProposal(w, proposal)
  const work = acceptProposal(w, proposal, 'workbuddy', newRef(), preview)
  assert.ok(work.matches(work.data))
  const week = readForAssistant(work.data, {
    name: 'get_weekly_report',
    args: {},
  })
  assert.ok(week && 'draft' in week)
  assert.match(week.draft, /本周完成/)
  assert.match(week.draft, /处理了网关与回执 · 25 分钟/)
  w.tasks.find((t) => t.id === '2')!.title = '改过标题'
  assert.throws(
    () => acceptProposal(w, proposal, 'codex', newRef(), preview),
    /更新/,
  )
  for (const taskId of ['10', '8', '1', '14', 'missing'])
    assert.throws(() =>
      describeProposal(w, {
        name: 'propose_focus',
        args: { taskId, minutes: 25 },
      }),
    )
  const timer: Proposal = {
    name: 'propose_focus',
    args: { taskId: '2', minutes: 45 },
  }
  const expected = describeProposal(w, timer)
  const begin = acceptProposal(w, timer, 'codex', newRef(), expected)
  assert.equal(begin.data.timer.remaining, 2700)
  assert.throws(() =>
    acceptProposal(begin.data, timer, 'codex', newRef(), expected),
  )
  const mismatch = { ...proposal, args: { ...proposal.args, projectId: 'p3' } }
  assert.throws(() => describeProposal(w, mismatch))
})
test('更新项目不会替代签收或丢失手写下一步和仍有效的任务链接', () => {
  const w = saveReturnPoint(initialWorkspace(), 'p1', {
    at: Date.now(),
    text: '上次联调',
    taskId: '2',
    next: '记录异常',
  })
  const proposal: Proposal = {
    name: 'propose_project',
    args: {
      projectId: 'p1',
      progress: 85,
      block: '等待测试环境',
      stoppedAt: '开始第二轮联调',
    },
  }
  const preview = describeProposal(w, proposal)
  const accepted = acceptProposal(w, proposal, 'codex', newRef(), preview)
  const p = accepted.data.projects[0]
  assert.equal(p.progress, 85)
  assert.equal(p.returnPoint?.next, '记录异常')
  assert.equal(p.returnPoint?.taskId, '2')
  assert.deepEqual(p.receipts, w.projects[0].receipts)
  assert.throws(() =>
    acceptProposal(accepted.data, proposal, 'codex', newRef(), preview),
  )
  assert.throws(() =>
    describeProposal(w, { name: 'propose_project', args: { projectId: 'p1' } }),
  )
  assert.throws(() =>
    describeProposal(w, {
      name: 'propose_project',
      args: { projectId: 'p1', block: '冲突', clearBlock: true },
    }),
  )
  const after = recordWork(
    w,
    { day, source: 'p1', title: '追加其他进展', mark: 'doing' },
    newRef(),
    'manual',
  )
  assert.ok(acceptProposal(after, proposal, 'codex', newRef(), preview))
})
