import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdir, mkdtemp, rm, writeFile, symlink, link } from 'node:fs/promises'
import { zstdCompressSync } from 'node:zlib'
import { scanAgentFiles } from '../desktop/agentFiles.ts'
import { initialWorkspace } from '../src/domain/seed.ts'
import { dateKey, offsetDate } from '../src/domain/dates.ts'
import { exportBackup, readBackup } from '../src/domain/backup.ts'
import {
  applyJournal,
  recorded,
  choicesFor,
  journalLines,
} from '../src/domain/workJournal.ts'
import {
  workBatch,
  workExcerpt,
  modelInput,
  redactWork,
  readProposals,
  type WorkClip,
  type WorkBatch,
} from '../src/domain/workCapture.ts'
import { reportText } from '../src/features/reports/reports.ts'
import { agendaCompletions, agendaEntries } from '../src/domain/agenda.ts'

const today = dateKey(),
  now = new Date(),
  time = now.getTime()
const jsonl = (...objects: unknown[]) =>
  objects.map((x) => JSON.stringify(x) + '\n').join('')
const packet = (...objects: unknown[]) => zstdCompressSync(jsonl(...objects))
const sample: WorkClip = {
  request: '核对联调清单',
  reply: '完成接口校验',
  time: '12:00',
  source: 'codex',
  ref: 'a'.repeat(32),
}
const batch: WorkBatch = {
  day: today,
  items: [
    {
      title: '核对联调清单',
      mark: 'done',
      summary: '完成接口校验',
      refs: [sample.ref],
    },
  ],
}
test('只读取勾选来源和本人当天文字，兼容连续 Zstandard 帧和 WorkBuddy 包装，排除上下文、推理及工具输出', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'tickroom-work-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const codex = join(root, '.codex', 'sessions', ...today.split('-')),
    buddy = join(root, '.workbuddy', 'projects', 'fixture'),
    dsh = join(root, '.dsh', 'sessions', 'local', 'test')
  for (const dir of [codex, buddy, dsh]) await mkdir(dir, { recursive: true })
  const event = (type: string, message: string, when = time) => ({
    type: 'event_msg',
    timestamp: new Date(when).toISOString(),
    payload: { type, message },
  })
  const response = (role: string, text: string, phase?: string) => ({
    type: 'response_item',
    timestamp: now.toISOString(),
    payload: {
      type: 'message',
      role,
      phase,
      content: [{ type: role === 'user' ? 'input_text' : 'output_text', text }],
    },
  })
  await writeFile(
    join(codex, 'one.jsonl'),
    jsonl(
      {
        type: 'session_meta',
        timestamp: now.toISOString(),
        payload: { cwd: 'forbidden', base_instructions: 'forbidden' },
      },
      response('user', '<environment_context>forbidden</environment_context>'),
      response(
        'user',
        '# Files pasted by the user:\nforbidden\n## My request:\n处理合同评审',
      ),
      response('assistant', 'forbidden', 'commentary'),
      {
        type: 'response_item',
        payload: { type: 'function_call_output', output: 'forbidden' },
      },
      response('assistant', '已整理合同意见', 'final_answer'),
      event('user_message', 'forbidden'),
    ) + '{"partial":',
  )
  await writeFile(
    join(codex, 'two.jsonl.zst'),
    Buffer.concat([
      packet(event('user_message', '昨日请求 forbidden', time - 86400000)),
      packet(event('user_message', '汇总回归结论')),
      packet(event('agent_message', '还有一个用例未执行')),
    ]),
  )
  const wb = (role: string, ...texts: string[]) => ({
    role,
    type: 'message',
    timestamp: time,
    content: texts.map((text) => ({
      type: role === 'user' ? 'input_text' : 'output_text',
      text,
    })),
  })
  await writeFile(
    join(buddy, 'one.jsonl'),
    jsonl(
      wb(
        'user',
        '<system-reminder>forbidden</system-reminder>',
        '<user_query>编写部署手册</user_query>',
      ),
      { type: 'function_call_result', output: 'forbidden' },
      wb('assistant', '手册初稿已整理'),
      wb('user', '<cb_summary><user_query>forbidden</user_query></cb_summary>'),
    ),
  )
  const ask = (kind: string, text: string) => ({
    type: 'user/message',
    time,
    data: { role: 'user', source: { kind }, content: [{ type: 'text', text }] },
  })
  const answer = {
    type: 'assistant/message',
    time,
    data: {
      message: {
        role: 'assistant',
        content: [
          { type: 'reasoning', text: 'forbidden' },
          { type: 'text', text: '梳理完成' },
        ],
      },
    },
  }
  const cut = Buffer.from(jsonl(ask('user', '梳理新需求')))
  const split = cut.indexOf(Buffer.from('新')) + 1
  await writeFile(
    join(dsh, 'a.v1.jsonl.zstd'),
    Buffer.concat([
      packet(
        { type: 'session', delegationDepth: 0 },
        ask('runtime-context', 'forbidden'),
      ),
      zstdCompressSync(cut.subarray(0, split)),
      zstdCompressSync(cut.subarray(split)),
      packet(
        { type: 'tool/result', time, data: { message: 'forbidden' } },
        answer,
      ),
    ]),
  )
  await writeFile(join(dsh, 'bad.jsonl.zst'), Buffer.from('bad'))
  const excluded = join(root, 'outside.jsonl')
  await writeFile(excluded, jsonl(event('user_message', 'forbidden')))
  await link(excluded, join(codex, 'hard.jsonl'))
  await symlink(
    root,
    join(codex, 'alias'),
    process.platform === 'win32' ? 'junction' : 'dir',
  )
  const all = scanAgentFiles(root, {
    sources: ['codex', 'workbuddy', 'dsh'],
    day: today,
  })
  assert.equal(all.clips.length, 4)
  assert.equal(all.reports[2].skipped, 1)
  assert.deepEqual(
    all.clips.map((c) => c.request).sort(),
    ['处理合同评审', '汇总回归结论', '编写部署手册', '梳理新需求'].sort(),
  )
  assert.equal(all.clips.find((c) => c.source === 'dsh')?.reply, '梳理完成')
  assert.equal(JSON.stringify(all).includes('forbidden'), false)
  assert.equal(JSON.stringify(all).includes(root), false)
  assert.equal(
    scanAgentFiles(root, { sources: ['workbuddy'], day: today }).clips.length,
    1,
  )
  assert.throws(() => scanAgentFiles(root, { sources: ['other'], day: today }))
  assert.throws(() =>
    scanAgentFiles(root, { sources: ['dsh'], day: today, path: excluded }),
  )
})
test('发送内容只包含序号与筛选后的对话摘录，屏蔽常见密钥、地址及技术内容', () => {
  const raw =
    '核对服务\nAuthorization: Bearer topsecret\nAPI_KEY=abc123456\n sk-abcdefghijklmn user@example.com 18812345678 10.1.3.8:22 https://secret.invalid/a C:\\Users\\Private\\Doc'
  const safe = redactWork(raw)
  assert.match(safe, /核对服务/)
  for (const v of [
    'abc123456',
    'topsecret',
    'sk-abc',
    'example.com',
    '18812',
    '10.1.3',
    'secret.invalid',
    'Private',
  ])
    assert.ok(!safe.includes(v))
  assert.ok(
    !workExcerpt(
      '核对数据\n\x60\x60\x60json\nsensitive\n\x60\x60\x60',
      360,
    ).includes('sensitive'),
  )
  const content = modelInput([{ ...sample, reply: raw }])
  assert.deepEqual(Object.keys(JSON.parse(content)[0]), [
    '序号',
    '请求',
    '答复',
  ])
  assert.ok(
    !content.includes(sample.ref) &&
      !content.includes('codex') &&
      !content.includes('topsecret'),
  )
})
test('模型返回只允许对应片段的候选，来源重复、越界或注入额外字段会被拒绝', () => {
  const one = {
    title: '更新手册',
    summary: '已整理说明',
    mark: 'done',
    evidence: [1],
  }
  const result = (...items: unknown[]) => JSON.stringify({ items })
  assert.equal(readProposals(result(one), [sample])[0].mark, 'done')
  assert.equal(
    readProposals(result(one), [{ ...sample, reply: '' }])[0].mark,
    'todo',
  )
  assert.throws(() => readProposals(result(one, one), [sample]))
  assert.throws(() =>
    readProposals(result({ ...one, evidence: [0] }), [sample]),
  )
  assert.throws(() =>
    readProposals(result({ ...one, taskId: 'override' }), [sample]),
  )
  assert.throws(() =>
    readProposals(result({ ...one, evidence: [2] }), [sample]),
  )
  assert.throws(() => workBatch.parse({ ...batch, clips: [sample] }))
})
test('工作记录需勾选才写入，完成日、项目阶段、工作日报、周报、备份与去重一致', () => {
  const w = initialWorkspace(),
    rows = choicesFor(w, batch)
  assert.equal(rows[0].selected, false)
  assert.throws(() => applyJournal(w, today, rows, true))
  const project = w.projects.find((p) => !p.archived)!
  rows[0].source = project.id
  rows[0].selected = true
  const { data, report } = applyJournal(w, today, rows, true)
  const task = data.tasks.at(-1)!
  assert.equal(data.tasks.length, w.tasks.length + 1)
  assert.equal(task.completedOn, today)
  assert.equal(task.source, project.id)
  assert.ok(task.stageId)
  assert.equal(
    agendaCompletions(data).filter((c) => c.id === task.id).length,
    1,
  )
  assert.equal(agendaEntries(data).filter((c) => c.id === task.id).length, 0)
  assert.ok(data.reports[report].includes('完成接口校验'))
  assert.ok(reportText(data, 'daily', false, '').body.includes('完成接口校验'))
  assert.ok(reportText(data, 'weekly', false, '').body.includes('完成接口校验'))
  assert.equal(journalLines(data, offsetDate(-2), offsetDate(-1)).length, 0)
  const restored = readBackup(JSON.stringify(exportBackup(data)))
  assert.equal(recorded(restored, batch.items[0], today)?.id, task.id)
  assert.throws(() => applyJournal(restored, today, rows, true))
  assert.throws(() => applyJournal(w, offsetDate(-1), rows, true))
  assert.equal(data.tasks.at(-1)?.workLog?.[0].text, '完成接口校验')
})
test('同日再次归纳时，已记录片段与新增工作分开处理', () => {
  const w = initialWorkspace()
  const first = choicesFor(w, batch)
  first[0].selected = true
  const saved = applyJournal(w, today, first, true).data
  const merged = {
    ...batch.items[0],
    title: '汇总联调进度',
    summary: '今日新增三个回归用例',
    refs: [sample.ref, 'c'.repeat(32)],
  }
  assert.ok(!recorded(saved, merged, today))
  const second = choicesFor(saved, { day: today, items: [merged] })
  second[0].selected = true
  const next = applyJournal(saved, today, second, true).data
  assert.deepEqual(next.tasks.at(-1)?.workLog?.[0].refs, ['c'.repeat(32)])
  assert.ok(recorded(next, merged, today))
})
test('关联任务只更新选中项，保留原截止日和标题，重复任务的后继不复制历史，过期草稿不覆盖其他编辑', () => {
  const w = initialWorkspace()
  const previous = {
    ...w.tasks[0],
    source: 'work',
    area: 'work' as const,
    done: false,
    due: offsetDate(-2),
    title: batch.items[0].title,
    repeat: 'daily' as const,
  }
  w.tasks = [previous]
  const rows = choicesFor(w, batch)
  assert.equal(rows[0].task, previous)
  rows[0].selected = true
  const changed = applyJournal(w, today, rows, false)
  assert.equal(changed.report, '')
  assert.equal(changed.data.tasks.length, 2)
  assert.equal(changed.data.tasks[0].id, previous.id)
  assert.equal(changed.data.tasks[0].due, previous.due)
  assert.equal(changed.data.tasks[1].workLog, undefined)
  assert.throws(() =>
    applyJournal(
      { ...w, tasks: [{ ...previous, title: '其他设备正在修改' }] },
      today,
      rows,
      true,
    ),
  )
  const next = choicesFor(changed.data, {
    day: today,
    items: [
      {
        title: '另一项工作',
        summary: '待沟通',
        refs: ['b'.repeat(32)],
        mark: 'todo',
      },
    ],
  })
  next[0].selected = true
  const title = today + ' · 工作日报'
  const another = applyJournal(
    { ...changed.data, reports: { [title]: '旧稿' } },
    today,
    next,
    true,
  )
  assert.equal(another.data.reports[title], '旧稿')
  assert.ok(another.data.reports[another.report].includes('待沟通'))
  assert.ok(another.data.reports[another.report].includes('完成接口校验'))
})
