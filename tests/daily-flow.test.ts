import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { WorkspaceDatabase } from '../desktop/database.ts'
import { dayNotices, DaySettings } from '../desktop/routine.ts'
import { dueNotices } from '../desktop/reminders.ts'
import type {
  Milestone,
  Task,
  Project,
  Workspace,
} from '../src/domain/model.ts'
import { dateKey, offsetDate } from '../src/domain/dates.ts'
import { blankWorkspace } from '../src/domain/seed.ts'
import {
  review,
  sign,
  receiptDetail,
  commitment,
  reschedule,
} from '../src/domain/delivery.ts'
import {
  agendaEntries,
  agendaCompletions,
  agendaOrder,
  firstAction,
  onCalendar,
} from '../src/domain/agenda.ts'
import { localPlans, planIssue } from '../src/domain/capture.ts'
import { nextDeliveryDate } from '../src/domain/workflow.ts'
import { withProgress } from '../src/domain/planner.ts'
import {
  replaceTask,
  skipOccurrence,
  removeTask,
  taskList,
} from '../src/domain/taskList.ts'
import {
  applyJournal,
  choicesFor,
  workReceipts,
} from '../src/domain/workJournal.ts'
import { reportText } from '../src/features/reports/reports.ts'
import { searchWorkspace } from '../src/domain/search.ts'
import { readBackup, exportBackup } from '../src/domain/backup.ts'
import { changes, applyChanges, merge } from '../src/domain/cloud.ts'
import {
  sizeOfWorkspace,
  invalidDeliveryChange,
  legacyLoss,
} from '../src/domain/compatibility.ts'

const day = '2026-12-30',
  now = +new Date(day + 'T12:00:00')
const project: Project = {
  id: 'app',
  name: '预约平台',
  delivery: '正式版',
  due: '2027-01-04',
  start: '2026-12-02',
  stages: ['联调', '验收'],
  stage: 0,
  block: '',
  progress: 65,
  archived: false,
  color: '#3065ed',
}
const task: Task = {
  id: 'main',
  source: project.id,
  area: 'work',
  title: '提交签收材料',
  description: '核对接口清册',
  status: 'todo',
  done: false,
  priority: 'high',
  time: '15:00',
  due: day,
}
const sample = (): Workspace => ({
  ...blankWorkspace(),
  projects: [project],
  tasks: [task],
})
const copy = (w: Workspace) => readBackup(JSON.stringify(exportBackup(w)))

test('启动偏好只保存站点和账号摘要，提醒自选时间、有工作日与迟到保护', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tickroom-day-'))
  try {
    const initial = new DaySettings(dir)
    assert.equal(initial.home, undefined)
    assert.deepEqual(dayNotices(initial.plan, new Date(day + 'T09:00:00')), [])
    assert.throws(() => initial.setHome('http://bad.example', 'id1'))
    initial.setHome('https://cloud.example', 'original-owner')
    assert.throws(() =>
      initial.setPlan({
        morning: '18:00',
        evening: '09:00',
        weekdaysOnly: true,
      }),
    )
    initial.setPlan({ morning: '09:00', evening: '18:00', weekdaysOnly: true })
    const saved = new DaySettings(dir)
    assert.equal(saved.status(saved.home!, 'other'), 'different')
    assert.equal(saved.status(saved.home!, 'original-owner'), 'current')
    assert.doesNotMatch(
      readFileSync(join(dir, 'day-settings.json'), 'utf8'),
      /original-owner/,
    )
    const at = (hhmm: string) =>
      dayNotices(saved.plan, new Date(day + 'T' + hhmm + ':00'))
    assert.equal(at('08:59').length, 0)
    assert.equal(at('09:00')[0].intent?.kind, 'studio')
    assert.equal(at('09:00')[0].key, at('09:44')[0].key)
    assert.equal(at('09:45').length, 0)
    assert.equal(at('18:01')[0].intent?.kind, 'workCapture')
    assert.equal(
      dayNotices(saved.plan, new Date('2027-01-02T09:01:00')).length,
      0,
    )
    saved.setHome()
    assert.equal(new DaySettings(dir).home, undefined)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('待跟进不挤掉今天硬截止，归档保留完成数与工作报告，不列远期清单', () => {
  const w = sample()
  w.projects.push({ ...project, id: 'site', name: '仓库改造', block: '缺样单' })
  w.tasks.unshift({
    ...task,
    id: 'waiting',
    status: 'waiting',
    source: 'site',
    title: '等外协',
    due: '2027-01-08',
    time: undefined,
    waiting: { contact: '对接人', material: '样单', followUp: '2027-01-01' },
  })
  assert.equal(firstAction(w, day)?.id, task.id)
  assert.equal(agendaEntries(w).sort(agendaOrder('smart', day))[0].id, task.id)
  w.tasks.push({
    ...task,
    id: 'far',
    title: '后年启动第二轮',
    due: offsetDate(430),
  })
  w.tasks.push({
    ...task,
    id: 'done',
    title: '联调已完成',
    done: true,
    completedOn: dateKey(),
  })
  const body = () => reportText(w, 'weekly', false, '').body
  assert.match(body(), /联调已完成/)
  assert.match(body(), /缺样单/)
  assert.doesNotMatch(body(), /后年启动第二轮/)
  w.projects[0] = { ...project, archived: true }
  assert.equal(agendaCompletions(w)[0].archived, true)
  assert.match(body(), /预约平台（已归档） · 联调已完成/)
})

test('复验需条件、记录、确认人和完成的事项，例外、正式通过和回退各保留一轮', () => {
  const w = sample()
  const old: Milestone = {
    id: 'm',
    title: '联调复验',
    result: 'revision',
    criteria: '18 项均通过',
    record: '16/18',
    due: '2026-12-31',
    deliverable: '用例清单',
  }
  const link = { ...task, milestoneId: 'm' }
  const candidate = {
    ...old,
    formal: true,
    result: 'accepted' as const,
    reviewer: '测试组',
    record: '确认回执 A',
  }
  assert.throws(
    () => review(old, { ...candidate, record: '  ' }, [], day),
    /记录/,
  )
  assert.throws(
    () => review(old, { ...candidate, criteria: '' }, [], day),
    /条件/,
  )
  assert.throws(() => review(old, candidate, [link], day), /未完成/)
  assert.throws(
    () => review(old, { ...candidate, formal: false }, [link], day),
    /普通提醒/,
  )
  assert.throws(
    () => review(old, { ...candidate, result: 'conditional' }, [link], day),
    /放行/,
  )
  const conditional = review(
    old,
    {
      ...candidate,
      result: 'conditional',
      exception: '现场补审',
      followUp: '2027-01-02',
    },
    [link],
    day,
  )
  assert.equal(
    nextDeliveryDate({ ...project, milestones: [conditional] }),
    '2027-01-02',
  )
  assert.equal(conditional.rounds?.[0].record, '16/18')
  assert.equal(conditional.rounds?.[0].day, undefined)
  assert.deepEqual(conditional.rounds?.[1].openItems, [task.title])
  const done = { ...link, done: true }
  const passed = review(conditional, candidate, [done], '2027-01-02')
  const again = review(
    passed,
    { ...candidate, result: 'revision', record: '追加缺陷' },
    [done],
    '2027-01-03',
  )
  assert.equal(again.rounds?.length, 4)
  assert.equal(again.rounds?.[2].result, 'accepted')
  assert.equal(again.exception, undefined)
  const after = {
    ...w,
    projects: [{ ...project, milestones: [passed] }],
    tasks: [done],
  }
  assert.equal(invalidDeliveryChange(w, after), false)
  assert.equal(invalidDeliveryChange(w, { ...after, tasks: [link] }), true)
  assert.equal(legacyLoss(after, w), true)
  assert.deepEqual(
    copy(after).projects[0].milestones?.[0].rounds,
    JSON.parse(JSON.stringify(passed.rounds)),
  )
})
test('改期基线、签收后停止催交、撤销恢复提醒，原任务不漂移', () => {
  const changed = {
    ...project,
    due: '2027-01-06',
    dueChanges: reschedule(project, '2027-01-06', '验收窗口后移', day),
  }
  assert.equal(commitment(changed), '2027-01-04')
  assert.equal(project.due, '2027-01-04')
  assert.throws(() => reschedule(project, '2027-01-06', '   '), /原因/)
  const signed = sign(
    changed,
    { kind: 'received', day: '2027-01-05', by: '客户', evidence: '回执 001' },
    '2027-01-05',
  )
  assert.match(receiptDetail(signed), /晚 1 天.*提前 1 天/)
  assert.equal(nextDeliveryDate(signed), '')
  assert.throws(() => reschedule(signed, '2027-01-08', '改期'), /撤销/)
  const revoked = sign(
    signed,
    { kind: 'revoked', day: '2027-01-06', by: '负责人', evidence: '误登记' },
    '2027-01-06',
  )
  assert.equal(nextDeliveryDate(revoked), '2027-01-06')
  assert.equal(revoked.receipts?.length, 2)
  assert.equal(copy({ ...sample(), projects: [revoked] }).tasks[0].due, day)
})

test('跨项目同名候选必须手选，删除仅留当日防重引用，撤销恢复可查', () => {
  const w = sample()
  w.projects.push({ ...project, id: 'alt', name: '其他项目' })
  const proposal = {
    title: task.title,
    summary: '其他项目已备好现场资料',
    mark: 'done' as const,
    refs: ['a'.repeat(32)],
  }
  const row = choicesFor(w, { day, items: [proposal] })[0]
  assert.equal(row.source, '')
  assert.equal(row.task, undefined)
  assert.equal(row.selected, false)
  assert.throws(
    () => applyJournal(w, day, [{ ...row, selected: true }], true, now),
    /归属/,
  )
  const selected = { ...row, source: 'alt', selected: true }
  const { data, report } = applyJournal(w, day, [selected], true, now)
  assert.equal(data.tasks[0].done, false)
  assert.match(data.reports[report], /现场资料/)
  for (const term of ['核对接口清册', '现场资料']) {
    assert.equal(taskList(data, '', '', term).length, 1)
    assert.equal(
      searchWorkspace(data, term).filter((r) => r.kind === 'task').length,
      1,
    )
  }
  assert.equal(searchWorkspace(sample(), '现场资料').length, 0)
  assert.equal(
    searchWorkspace(data, '现场资料').some((x) => x.kind === 'savedReport'),
    true,
  )
  const removed = removeTask(data, data.tasks[1].id, now)!
  assert.equal(
    workReceipts(copy(removed.data), day).get(proposal.refs[0])?.removed,
    true,
  )
  assert.doesNotMatch(JSON.stringify(removed.data.retiredWork), /现场|其他项目/)
  assert.throws(
    () => applyJournal(removed.data, day, [selected], true, now),
    /已记录/,
  )
  assert.equal(removed.undo(removed.data).retiredWork, undefined)
  assert.equal(workReceipts(removed.data, '2026-12-31').size, 0)
})
test('准备进度满格仍需确认达成，月份目标与家务分别识别', () => {
  const w = sample()
  const plans = localPlans(
    w,
    '明年4月办婚礼，明年6月之前通过雅思考试，每周六上午9点打扫房间',
    day,
  )
  assert.deepEqual(
    plans.map((p) => p.kind),
    ['goal', 'goal', 'task'],
  )
  assert.equal(plans[2].repeat, 'weekly')
  const related = localPlans(w, '明天在预约平台补测试报告，周五验收', day)
  assert.equal(related[1].kind, 'milestone')
  assert.equal(related[1].source, project.id)
  assert.match(planIssue(w, related[1]) || '', /交付物/)
  w.goals = [{ name: '雅思', id: 'exam', autoProgress: true, pct: 0 }]
  w.tasks = [
    { ...task, goalId: 'exam', done: true },
    { ...task, id: 'rest', goalId: 'exam' },
  ]
  const ready = withProgress(removeTask(w, 'rest', now)!.data)
  assert.equal(ready.goals![0].pct, 100)
  assert.match(
    agendaEntries(ready).find((r) => r.kind === 'goal')!.detail,
    /待确认/,
  )
})
test('月末、单次改期和跳过保留规则，重开旧任务不增加下一次，家庭静音仍可从清单恢复', () => {
  const w = sample()
  const jan = {
    ...task,
    area: 'life' as const,
    source: 'life',
    repeat: 'monthly' as const,
    due: '2027-01-31',
  }
  w.tasks = [jan]
  const moved = skipOccurrence(w, jan, day)
  assert.equal(moved.tasks[0].due, '2027-02-28')
  assert.equal(moved.tasks[0].done, false)
  const mar = replaceTask(moved, { ...moved.tasks[0], done: true }, now)
  assert.equal(mar.tasks[1].due, '2027-03-31')
  assert.equal(mar.tasks[0].followingId, mar.tasks[1].id)
  const later = replaceTask(mar, { ...mar.tasks[1], done: true }, now)
  for (const sample of [mar, later]) {
    const reopened = replaceTask(
      sample,
      { ...sample.tasks[0], done: false },
      now,
    )
    assert.equal(
      replaceTask(reopened, { ...reopened.tasks[0], done: true }, now).tasks
        .length,
      sample.tasks.length,
    )
  }
  const weekly = replaceTask(
    w,
    {
      ...jan,
      repeat: 'weekly',
      scheduledDue: '2027-01-01',
      due: '2027-01-02',
      done: true,
    },
    now,
  )
  assert.equal(weekly.tasks[1].due, '2027-01-08')
  const weeklyPreview = onCalendar(
    agendaEntries({
      ...w,
      tasks: [
        {
          ...jan,
          repeat: 'weekly',
          scheduledDue: '2027-01-01',
          due: '2027-01-02',
        },
      ],
    }),
    ['2027-01-02', '2027-01-08', '2027-01-09'],
  )
  assert.equal(weeklyPreview.get('2027-01-08')?.[0].projected, true)
  assert.equal(weeklyPreview.get('2027-01-09')?.length, 0)
  const silent = {
    ...w,
    tasks: [{ ...jan, due: day, time: '09:00', mutedInFamily: true }],
  }
  assert.equal(dueNotices(silent, new Date(now)).length, 0)
  assert.deepEqual(
    agendaEntries(silent).map((row) => row.kind),
    ['delivery'],
  )
  assert.equal(taskList(silent, '', '', '').length, 1)
})
test('SQLite 从旧工作区升级，关闭重启保留草稿，独立副本可恢复导入前内容', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tickroom-restore-'))
  const file = join(dir, 'base.db'),
    backup = join(dir, 'copy.db')
  let db: WorkspaceDatabase | undefined
  try {
    db = new WorkspaceDatabase(file)
    const base = sample(),
      draft = { title: '当日', body: '离线记录', at: now }
    db.save(0, base)
    db.save(1, {
      ...base,
      reportDrafts: { today: draft },
      retiredWork: { ['c'.repeat(32)]: day },
    })
    db.close()
    db = new WorkspaceDatabase(file)
    assert.deepEqual(db.load().data?.reportDrafts?.today, draft)
    db.copyTo(backup)
    db.close()
    db = new WorkspaceDatabase(backup)
    db.save(2, blankWorkspace(), true)
    assert.equal(db.load().data?.reportDrafts, undefined)
    db.restorePrevious()
    assert.deepEqual(db.load().data?.reportDrafts?.today, draft)
    assert.equal(db.load().data?.retiredWork?.['c'.repeat(32)], day)
    assert.equal(db.load().data?.tasks[0].id, task.id)
  } finally {
    db?.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
test('报告草稿与练习心得随备份、分项增量同步和冲突合并保留，容量计入多字节正文', () => {
  const a = sample()
  const b = {
    ...a,
    tasks: [
      { ...task, practice: { run: 'digest-id', day, result: '对照复现' } },
    ],
    reportDrafts: { draft: { title: '日报', body: '跨设备草稿', at: now } },
  }
  const roundtrip = applyChanges(a, changes(a, b))
  assert.equal(
    reportText(a, 'daily', false, '', false, day).title.slice(0, 10),
    day,
  )
  assert.deepEqual(copy(roundtrip).reportDrafts, b.reportDrafts)
  assert.equal(searchWorkspace(roundtrip, '对照复现')[0].id, task.id)
  assert.equal(
    merge(a, b, { ...a, reports: { old: '先前的报告' } })?.reportDrafts?.draft
      .body,
    '跨设备草稿',
  )
  assert.equal(
    merge(a, b, {
      ...a,
      reportDrafts: { draft: { title: '日报', body: '另一稿', at: now } },
    }),
    null,
  )
  assert.equal(sizeOfWorkspace(b).bytes, Buffer.byteLength(JSON.stringify(b)))
})
