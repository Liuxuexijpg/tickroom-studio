import { test } from 'node:test'
import assert from 'node:assert/strict'
import { initialWorkspace, blankWorkspace } from '../src/domain/seed.ts'
import { dateKey, offsetDate } from '../src/domain/dates.ts'
import {
  projectReturn,
  latestReturn,
  recordWork,
  saveReturnPoint,
  newRef,
} from '../src/domain/continuity.ts'
import { exportBackup, readBackup } from '../src/domain/backup.ts'
import { format, legacyLoss } from '../src/domain/compatibility.ts'
import { looseSessions, missedWork } from '../src/domain/candidates.ts'
import {
  applyJournal,
  choicesFor,
  journalLines,
  workReceipts,
} from '../src/domain/workJournal.ts'
import { reportText } from '../src/features/reports/reports.ts'
import { modelInput, type WorkClip } from '../src/domain/workCapture.ts'
import { UsageLedger, usageClues, aggregateUsage } from '../src/domain/usage.ts'

const day = dateKey()
const start = new Date(day + 'T10:00:00').getTime()
const sample = {
  day,
  title: '排查临时联调问题',
  source: 'work',
  minutes: 18,
  mark: 'done' as const,
}
test('补记的工作按实际日归档，专注不叠加，避免重复项目与重复提交', () => {
  const w = blankWorkspace()
  const ref = newRef()
  const after = recordWork(w, sample, ref, 'manual')
  assert.equal(after.tasks.length, 1)
  assert.equal(after.tasks[0].completedOn, day)
  assert.deepEqual(after.sessions, w.sessions)
  assert.equal(after.timer, w.timer)
  assert.ok(workReceipts(after, day).has(ref))
  const text = journalLines(after, day, day)[0]
  assert.match(text, /补记.*18 分钟/)
  assert.equal(text.split(sample.title).length, 2)
  assert.match(reportText(after, 'daily', false, '').body, /18 分钟/)
  assert.match(reportText(after, 'weekly', false, '').body, /18 分钟/)
  assert.throws(() => recordWork(after, sample, ref, 'manual'))
  assert.throws(() => recordWork(after, sample, newRef(), 'manual'))
  for (const patch of [
    { minutes: 0 },
    { minutes: 1441 },
    { day: offsetDate(1) },
    { day: offsetDate(-31) },
    { title: ' ' },
    { source: 'missing' },
  ]) {
    assert.throws(() =>
      recordWork(w, { ...sample, ...patch }, newRef(), 'manual'),
    )
  }
  const old = recordWork(
    w,
    { ...sample, day: offsetDate(-4) },
    newRef(),
    'manual',
  )
  assert.equal(old.tasks[0].completedOn, offsetDate(-4))
  assert.equal(journalLines(old, day, day).length, 0)
  const copy = readBackup(JSON.stringify(exportBackup(after)))
  assert.equal(copy.tasks[0].workStamps?.[ref].minutes, 18)
  assert.equal(format, '5')
  assert.ok(legacyLoss(copy, w))
})
test('补记已有任务保留截止日，重复任务仅本次有记录，停表只结算正在计时的片段', () => {
  const w = blankWorkspace()
  const due = offsetDate(-2)
  w.tasks = [
    {
      id: 'task',
      area: 'work',
      title: sample.title,
      due,
      source: 'work',
      priority: 'medium',
      status: 'doing',
      repeat: 'daily',
      done: false,
    },
  ]
  w.timer = {
    phase: 'running',
    started: start - 60000,
    source: 'work',
    taskId: 'task',
    remaining: 1500,
    minutes: 25,
  }
  assert.throws(() =>
    recordWork(
      w,
      { ...sample, taskId: 'task', day: offsetDate(-1) },
      newRef(),
      'manual',
      start,
    ),
  )
  const after = recordWork(
    w,
    { ...sample, taskId: 'task' },
    newRef(),
    'manual',
    start,
  )
  const done = after.tasks.find((t) => t.done)!
  assert.equal(done.due, due)
  assert.equal(done.completedOn, day)
  assert.equal(after.tasks.find((t) => !t.done)?.workStamps, undefined)
  assert.ok(after.tasks.some((t) => !t.done))
  assert.equal(after.sessions.length, 1)
  assert.equal(after.sessions[0].end - after.sessions[0].start, 60000)
})
test('项目现场保留手写下一步，后续记录另显，归档、删除和跨项目链接不会误跳转', () => {
  const w = initialWorkspace()
  const p = w.projects.find((p) => !p.archived)!
  const after = recordWork(
    w,
    { ...sample, source: p.id, mark: 'doing' },
    newRef(),
    'manual',
    start,
  )
  const taskId = after.tasks.at(-1)!.id
  const point = {
    at: start - 1,
    text: '已完成参数比对',
    next: '等现场样例',
    taskId,
  }
  const saved = saveReturnPoint(after, p.id, point)
  const project = saved.projects.find((item) => item.id === p.id)!
  const last = projectReturn(saved, project)!
  assert.equal(last.next, point.next)
  assert.equal(last.task?.id, taskId)
  assert.equal(last.newer?.text, sample.title)
  assert.ok(legacyLoss(saved, after))
  assert.throws(() => saveReturnPoint(w, p.id, { ...point, note: 'invalid' }))
  assert.throws(() =>
    saveReturnPoint(saved, p.id, { ...point, milestoneId: 'missing' }),
  )
  assert.equal(projectReturn({ ...saved, tasks: [] }, project)?.task, undefined)
  assert.equal(projectReturn(saved, { ...project, archived: true }), undefined)
  assert.equal(latestReturn({ ...saved, projects: [project] })?.at, point.at)
  const roundtrip = readBackup(JSON.stringify(exportBackup(saved)))
  assert.deepEqual(
    roundtrip.projects.find((item) => item.id === p.id)?.returnPoint,
    point,
  )
  const focus = {
    start,
    end: start + 130000,
    source: p.id,
    taskId,
    round: false,
  }
  const clear = saveReturnPoint(
    { ...saved, sessions: [focus] },
    p.id,
    undefined,
  )
  assert.equal(
    projectReturn(
      clear,
      clear.projects.find((item) => item.id === p.id)!,
    )?.manual,
    false,
  )
  assert.match(
    latestReturn({
      ...clear,
      projects: clear.projects.filter((item) => item.id === p.id),
    })!.text,
    /上次专注/,
  )
})
test('自动找出未关联的工作专注，排除学习、短时、已经确认与撤销后删除的条目', () => {
  const w = blankWorkspace()
  const s = { start, end: start + 360000, source: 'work', round: false }
  w.sessions = [
    s,
    { ...s, source: 'study' },
    { ...s, taskId: 'linked' },
    { ...s, end: start + 6000 },
  ]
  const candidates = looseSessions(w, day)
  assert.equal(candidates.length, 1)
  const { ref, minutes } = candidates[0]
  assert.equal(minutes, 6)
  const next = recordWork(w, { ...sample, minutes }, ref, 'manual')
  assert.equal(looseSessions(next, day).length, 0)
  assert.equal(
    looseSessions({ ...w, retiredWork: { [ref]: day } }, day).length,
    0,
  )
  assert.equal(next.sessions.length, w.sessions.length)
})
test('自动补记只给出候选，合并同一请求，未答复和已登记片段不纳入，统计需单独勾选', () => {
  const c: WorkClip = {
    source: 'codex',
    ref: newRef(),
    request: '核对回执字段',
    reply: '已经完成比对',
    time: '10:20',
  }
  const other = {
    ...c,
    ref: newRef(),
    request: '排查联调问题',
    reply: '建议接着排查，未完成',
  }
  const clips = [
    c,
    { ...c, ref: newRef() },
    { ...c, ref: newRef(), request: '继续' },
    other,
    { ...c, reply: '', request: '明天吃什么', ref: newRef() },
  ]
  const rows = missedWork(clips, new Map())
  assert.equal(rows.length, 2)
  assert.equal(rows[0].refs.length, 2)
  assert.equal(rows[0].mark, 'done')
  assert.equal(rows[1].mark, 'doing')
  const w = blankWorkspace()
  const choices = choicesFor(w, { day, items: rows })
  assert.ok(choices.every((r) => !r.selected))
  choices[0].selected = true
  choices[0].minutes = 26
  const { data } = applyJournal(w, day, choices, false)
  assert.equal(data.tasks[0].workStamps?.[c.ref].minutes, 26)
  assert.equal(missedWork(clips, workReceipts(data, day)).length, 1)
  const clues = usageClues(
    {
      day,
      apps: [
        { app: 'chrome', seconds: 230 },
        { app: 'codex', seconds: 1200 },
        { app: 'code', seconds: 1105 },
      ],
    },
    clips,
  )
  assert.deepEqual(
    clues.map((c) => c.represented),
    [true, false],
  )
  assert.ok(!modelInput(clips).includes('软件用时'))
  const input = JSON.parse(modelInput(clips, clues.slice(1)))
  assert.deepEqual(input.软件用时, [{ 应用: 'VS Code', 当天分钟: 18 }])
  assert.equal(input.工作片段.length, clips.length)
})
test('本机用时需要主动开启，不记录切换、空闲、锁屏、跨日、休眠、异常进程和排除项，只保留十四天', () => {
  const app = new UsageLedger()
  const tick = (seconds: number, name = 'code.exe', active = true) =>
    app.sample(name, start + seconds * 1000, active)
  tick(0)
  tick(10)
  assert.deepEqual(app.state.days, [])
  app.change({ kind: 'enabled', value: true })
  tick(20)
  tick(30)
  tick(40, 'Code')
  tick(50, 'obsidian')
  tick(60, 'obsidian')
  tick(70, 'obsidian', false)
  tick(80, 'obsidian')
  tick(150, 'obsidian')
  tick(160, 'lockapp')
  tick(170, 'lockapp')
  tick(180, 'C:/private/data')
  tick(190, 'C:/private/data')
  app.change({ kind: 'pause', value: true })
  tick(200)
  tick(210)
  app.change({ kind: 'pause', value: false })
  tick(220)
  assert.deepEqual(aggregateUsage(app.state.days), [
    { app: 'code', seconds: 20 },
    { app: 'obsidian', seconds: 10 },
  ])
  app.change({ kind: 'exclude', app: 'CODE.EXE', value: true })
  tick(230)
  tick(240)
  assert.deepEqual(aggregateUsage(app.state.days), [
    { app: 'obsidian', seconds: 10 },
  ])
  assert.throws(() =>
    app.change({ kind: 'exclude', app: 'dir/file', value: true }),
  )
  const midnight = new Date(offsetDate(1) + 'T00:00:00').getTime()
  app.sample('obsidian', midnight - 5000)
  app.sample('obsidian', midnight + 5000)
  assert.equal(app.state.days.length, 1)
  assert.equal(
    new UsageLedger(app.state, new Date(offsetDate(14) + 'T12:00:00').getTime())
      .state.days.length,
    0,
  )
  app.change({ kind: 'clear' })
  assert.deepEqual(app.state.days, [])
  assert.deepEqual(app.state.hidden, ['code'])
})
