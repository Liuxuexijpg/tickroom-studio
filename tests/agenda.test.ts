import { taskDraft } from '../src/features/ai/drafts.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { initialWorkspace } from '../src/domain/seed.ts'
import {
  agendaEntries,
  agendaCompletions,
  agendaOrder,
  calendarDays,
  onCalendar,
} from '../src/domain/agenda.ts'
import {
  applyPlans,
  commandDialog,
  localPlans,
  preparePlans,
  planIssue,
} from '../src/domain/capture.ts'
import { nextDate } from '../src/domain/recurrence.ts'
import { replaceTask } from '../src/domain/taskList.ts'
import { readBackup, exportBackup } from '../src/domain/backup.ts'
import type { Workspace } from '../src/domain/model.ts'

const today = '2026-12-12'
function blank(): Workspace {
  return {
    ...initialWorkspace(),
    tasks: [],
    goals: [],
    projects: [],
    topics: [],
  }
}
test('完成记录归入完成日，已归档项目保留历史，不生成重复预览或影响待办', () => {
  const w = blank()
  const base = initialWorkspace()
  const template = {
    ...base.tasks[0],
    done: true,
    due: '2026-12-03',
    completedOn: today,
    repeat: 'daily' as const,
    source: 'work',
  }
  w.tasks = [
    template,
    { ...template, id: 'old', completedOn: undefined },
    { ...template, id: 'archived', source: 'archived' },
    {
      ...template,
      id: 'next',
      done: false,
      due: '2026-12-13',
      completedOn: undefined,
    },
  ]
  w.projects = [{ ...base.projects[0], id: 'archived', archived: true }]
  const done = agendaCompletions(w)
  assert.deepEqual(
    done.map((r) => r.due),
    [today, '', today],
  )
  assert.equal(done[0].task?.due, '2026-12-03')
  assert.equal(agendaEntries(w).length, 1)
  assert.equal(
    [...onCalendar(done, calendarDays(today, false)).values()].flat().length,
    2,
  )
  assert.deepEqual(
    [...done, ...agendaEntries(w)]
      .sort(agendaOrder('smart', today))
      .map((r) => r.due),
    ['2026-12-13', today, today, ''],
  )
})
test('本地整理保留月目标，区分某月以前和具体日期，中文时间及重复可一起输入', () => {
  const w = blank()
  const plans = localPlans(
    w,
    '明年4月份旅行，明年6月份之前通过考试，每周六上午9点整理家里，明晚8点半跑步，下周二提交版本',
    today,
  )
  assert.deepEqual(
    plans.map((p) => [p.title, p.area, p.kind, p.due, p.time, p.repeat]),
    [
      ['旅行', 'life', 'goal', '2027-04', '', ''],
      ['通过考试', 'study', 'goal', '2027-05-31', '', ''],
      ['整理家里', 'life', 'task', today, '09:00', 'weekly'],
      ['跑步', 'life', 'task', '2026-12-13', '20:30', ''],
      ['提交版本', 'work', 'task', '2026-12-15', '', ''],
    ],
  )
  assert.equal(w.tasks.length, 0)
  const data = applyPlans(w, plans)
  const restored = readBackup(JSON.stringify(exportBackup(data)))
  assert.equal(restored.tasks[0].time, '09:00')
  assert.equal(restored.tasks[0].repeat, 'weekly')
  assert.equal(restored.goals?.[0].due, '2027-04')
  assert.equal(restored.goals?.[1].area, 'study')
})
test('只接受合法模型草稿，忽略额外字段，找不到项目时阻止整批保存', () => {
  const w = initialWorkspace()
  for (const invalid of [
    [],
    [{ title: '空', due: '2027-02-29' }],
    [{ title: '时间', time: '24:15' }],
    [{ title: '重复', repeat: 'always' }],
    [{ title: '类型', kind: 'delete' }],
  ])
    assert.throws(() => preparePlans(w, invalid))
  const plans = preparePlans(w, [
    { title: '验收', kind: 'milestone', due: today, source: '没有这个项目' },
    {
      title: '学习',
      source: w.topics[0].name,
      area: 'work',
      done: true,
      id: 'unexpected',
    },
  ])
  assert.ok(planIssue(w, plans[0]))
  assert.equal(applyPlans(w, plans), w)
  plans[0].source = w.projects[0].id
  assert.equal(applyPlans(w, plans), w)
  plans[0].deliverable = '测试材料'
  const next = applyPlans(w, plans)
  assert.equal(next.projects[0].milestones?.at(-1)?.result, 'pending')
  assert.equal(next.projects[0].milestones?.at(-1)?.deliverable, '测试材料')
  assert.equal(next.tasks.at(-1)?.area, 'study')
  assert.equal(next.tasks.at(-1)?.done, false)
  assert.notEqual(next.tasks.at(-1)?.id, 'unexpected')
  assert.equal(next.tasks.at(-1)?.source, w.topics[0].id)
})
test('总日程排除归档、已完成和已验收项，优先级与建议顺序可切换', () => {
  const w = blank()
  const project = initialWorkspace().projects[0]
  w.projects = [
    { ...project, archived: true },
    {
      ...project,
      id: 'other',
      milestones: [
        {
          id: 'passed',
          title: '通过',
          due: today,
          result: 'accepted',
          deliverable: '',
          criteria: '',
          record: '',
        },
      ],
      due: '',
    },
  ]
  const data = applyPlans(
    w,
    preparePlans(w, [
      { title: '更远', priority: 'high', due: '2027-01-03' },
      { title: '晚了', priority: 'low', due: '2026-12-11' },
      { title: '今天', due: today },
      { title: '未安排' },
    ]),
  )
  data.tasks.push(
    { ...data.tasks[0], id: 'hidden', source: project.id },
    { ...data.tasks[0], id: 'done', done: true },
  )
  data.goals = [{ id: 'old', name: '已达成', pct: 100 }]
  const rows = agendaEntries(data)
  assert.deepEqual(
    rows.sort(agendaOrder('smart', today)).map((x) => x.title),
    ['晚了', '今天', '更远', '未安排'],
  )
  assert.deepEqual(
    rows.sort(agendaOrder('priority', today)).map((x) => x.title),
    ['更远', '今天', '未安排', '晚了'],
  )
})
test('日历预览不复制待办，完成后仅生成一个后继任务，重新打开旧记录不会重复生成', () => {
  const w = blank()
  const data = applyPlans(w, localPlans(w, '每周六9点运动', today))
  const days = calendarDays('2027-01-01', true)
  assert.equal(days[0], '2026-12-28')
  assert.equal(days.at(-1), '2027-01-31')
  const calendar = onCalendar(agendaEntries(data), days)
  assert.equal(calendar.get('2027-01-02')?.[0].projected, true)
  assert.equal(data.tasks.length, 1)
  const now = +new Date('2026-12-26T10:00:00')
  const next = replaceTask(data, { ...data.tasks[0], done: true }, now)
  assert.equal(next.tasks[0].repeat, undefined)
  assert.equal(next.tasks[1].due, '2026-12-26')
  assert.equal(next.tasks[1].time, '09:00')
  const reopened = replaceTask(next, { ...next.tasks[0], done: false }, now)
  assert.equal(
    replaceTask(reopened, { ...reopened.tasks[0], done: true }, now).tasks
      .length,
    2,
  )
})
test('重复任务在月末、闰年和跨周末时保留原日期规则', () => {
  assert.equal(
    nextDate({ repeat: 'monthly', due: '2027-01-31' }, today),
    '2027-02-28',
  )
  assert.equal(
    nextDate({ repeat: 'monthly', due: '2027-02-28', anchorDay: 31 }, today),
    '2027-03-31',
  )
  assert.equal(
    nextDate({ repeat: 'monthly', due: '2028-01-31' }, today),
    '2028-02-29',
  )
  assert.equal(
    nextDate({ repeat: 'weekdays', due: '2026-12-11' }, today),
    '2026-12-14',
  )
  assert.equal(nextDate({ repeat: 'daily', due: '2025-01-31' }, today), today)
})
test('单一指令转到原有操作，多事项保持草稿确认', () => {
  assert.deepEqual(commandDialog('帮我写一份周报'), {
    kind: 'report',
    type: 'weekly',
  })
  assert.equal(commandDialog('开始 25 分钟专注')?.kind, 'focus')
  assert.equal(commandDialog('新建一个项目：升级系统')?.kind, 'project')
  assert.equal(commandDialog('整理文档已完成')?.kind, 'complete')
  assert.equal(commandDialog('周五完成任务，周六休息'), undefined)
})
test('输入框示例支持空格、工作事项类型和生活分类', () => {
  const plans = localPlans(
    blank(),
    '周五提交测试报告，每周六上午 9 点整理房间',
    today,
  )
  assert.equal(plans[0].itemType, 'test')
  assert.equal(plans[1].time, '09:00')
  assert.equal(plans[1].area, 'life')
  assert.equal(plans[1].title, '整理房间')
})
test('专用任务表单复用提醒和重复值范围', () => {
  const task = taskDraft(
    JSON.stringify({
      title: '周会',
      time: '09:30',
      repeat: 'weekly',
      due: '2027-01-07',
    }),
  )
  assert.equal(task.time, '09:30')
  assert.equal(task.repeat, 'weekly')
  assert.throws(() =>
    taskDraft(JSON.stringify({ title: '周会', time: '25:90' })),
  )
})
test('离线安排可以读出汉字日期和提醒时间，不把星期或普通文字当成时刻', () => {
  const w = initialWorkspace()
  const items = localPlans(
    w,
    '明天上午十点提交设计稿，每周三九点半跑步，明年四月旅行，明年六月之前完成课程，每月十五号下午两点四十五分打扫房间，明天多读一点书，周三早点睡',
    '2026-12-13',
  )
  assert.deepEqual(
    items.map((x) => [x.title, x.due, x.time]),
    [
      ['提交设计稿', '2026-12-14', '10:00'],
      ['跑步', '2026-12-16', '09:30'],
      ['旅行', '2027-04', ''],
      ['完成课程', '2027-05-31', ''],
      ['打扫房间', '2026-12-15', '14:45'],
      ['多读一点书', '2026-12-14', ''],
      ['早点睡', '2026-12-16', ''],
    ],
  )
})
