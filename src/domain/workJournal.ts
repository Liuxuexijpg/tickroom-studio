import { dateKey } from './dates.ts'
import type { Workspace, Task } from './model.ts'
import { projectStages } from './workflow.ts'
import { active, sourceName } from './selectors.ts'
import { replaceTask } from './taskList.ts'
import { same } from './cloud.ts'
import {
  workBatch,
  workMarks,
  type Proposal,
  type WorkBatch,
} from './workCapture.ts'

const norm = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{P}\p{Z}\s]+/gu, '')
export type JournalChoice = Proposal & {
  reattach?: boolean
  selected: boolean
  source: string
  task?: Task
}
export function eligibleTasks(w: Workspace) {
  const allowed = new Set(['work', ...active(w).map((p) => p.id)])
  return w.tasks.filter(
    (t) => t.area === 'work' && !t.done && allowed.has(t.source),
  )
}
export function workReceipts(w: Workspace, day: string) {
  const found = new Map<
    string,
    Pick<Task, 'id' | 'title'> & { removed?: boolean }
  >()
  for (const [ref, when] of Object.entries(w.retiredWork || {}))
    if (when === day)
      found.set(ref, { id: '', title: '已删除任务', removed: true })
  for (const task of w.tasks)
    for (const log of task.workLog || [])
      if (log.day === day) for (const id of log.refs) found.set(id, task)
  return found
}
export function recorded(
  w: Workspace,
  proposal: Proposal,
  day: string,
  known = workReceipts(w, day),
) {
  if (proposal.refs.every((id) => known.has(id)))
    return (
      proposal.refs.map((id) => known.get(id)).find((t) => t && !t.removed) ||
      known.get(proposal.refs[0])
    )
  return w.tasks.find(
    (t) =>
      norm(t.title) === norm(proposal.title) &&
      t.workLog?.some(
        (row) => row.day === day && norm(row.text) === norm(proposal.summary),
      ),
  )
}
export function choicesFor(w: Workspace, batch: WorkBatch): JournalChoice[] {
  const open = eligibleTasks(w)
  return batch.items.map((item) => {
    const candidates = open.filter((t) => norm(t.title) === norm(item.title))
    // No inferred task can change status without a user selecting its checkbox.
    const match = candidates.length === 1 ? candidates[0] : undefined
    const projects = active(w).filter(
      (p) =>
        norm(p.name).length >= 2 &&
        norm(item.title + ' ' + item.summary).includes(norm(p.name)),
    )
    const ambiguous =
      projects.length > 1 ||
      candidates.length > 1 ||
      (match && projects.length === 1 && projects[0].id !== match.source)
    return {
      ...item,
      selected: false,
      task: ambiguous ? undefined : match,
      source: ambiguous
        ? ''
        : match?.source || (projects.length === 1 ? projects[0].id : 'work'),
    }
  })
}
export function selectedWork(day: string, rows: JournalChoice[]) {
  const items = rows
    .filter((r) => r.selected)
    .map(({ refs, title, summary, mark, minutes }) => ({
      ...(minutes !== undefined ? { minutes } : {}),
      title: title.trim(),
      summary: summary.trim(),
      mark,
      refs,
    }))
  const parsed = workBatch.safeParse({ day, items })
  if (!parsed.success)
    throw Error(
      '请勾选工作记录，并检查标题、摘要和用时。用时填写 1 到 1440 的整数。',
    )
  return parsed.data
}
const plain = (s: string) =>
  s
    .replace(/[\r\n]+/g, ' ')
    .replaceAll('<', '&lt;')
    .replace(/([\[\]*_~\x60])/g, '\\$1')
export function journalLines(w: Workspace, from: string, through: string) {
  const lines: string[] = []
  const sources = new Set(['work', ...w.projects.map((p) => p.id)])
  for (const t of w.tasks) {
    if (t.area !== 'work' || !sources.has(t.source)) continue
    for (const log of t.workLog || []) {
      if (log.day < from || log.day > through) continue
      const stamp = t.workStamps?.[log.refs[0]]
      lines.push(
        '- ' +
          (from === through ? '' : log.day + ' · ') +
          '【' +
          workMarks[log.mark] +
          '】' +
          plain(sourceName(w, t.source)) +
          (w.projects.some((p) => p.id === t.source && p.archived)
            ? '（已归档）'
            : '') +
          ' / ' +
          plain(t.title) +
          (log.text === t.title ? '' : '　' + plain(log.text)) +
          (stamp?.origin === 'manual' ? ' · 补记' : '') +
          (stamp?.minutes ? ' · ' + stamp.minutes + ' 分钟' : ''),
      )
    }
  }
  return lines
}
function writeTask(
  w: Workspace,
  row: JournalChoice,
  proposal: Proposal,
  day: string,
  now: number,
) {
  const prior = row.task
  if (prior) {
    const actual = eligibleTasks(w).find((t) => t.id === prior.id)
    if (!actual || !same(actual, prior) || actual.source !== row.source)
      throw Error('关联任务已变化，请重新选择。')
    if ((prior.workLog?.length || 0) >= 1000)
      throw Error('这项任务的记录已满，请另建任务。')
  }
  const project = active(w).find((p) => p.id === row.source)
  if (!project && row.source !== 'work')
    throw Error('项目已归档或不存在，请重新选择。')
  if (
    !prior &&
    w.tasks.some(
      (t) =>
        t.source === row.source &&
        norm(t.title) === norm(proposal.title) &&
        (!t.done || t.completedOn === day),
    )
  )
    throw Error(
      '已有同名任务「' + proposal.title + '」，请关联原任务或更改标题。',
    )
  const done = proposal.mark === 'done'
  const item: Task = {
    ...(prior || {
      id: crypto.randomUUID(),
      title: proposal.title,
      area: 'work',
      source: row.source,
      stageId: project ? projectStages(project)[project.stage]?.id : undefined,
      priority: 'medium',
      due: day,
    }),
    done,
    completedOn: done ? day : undefined,
    status: proposal.mark === 'done' ? prior?.status || 'todo' : proposal.mark,
    workStamps: {
      ...prior?.workStamps,
      [proposal.refs[0]]: {
        origin: 'assistant',
        at: now,
        minutes: proposal.minutes,
      },
    },
    workLog: [
      ...(prior?.workLog || []),
      { day, refs: proposal.refs, text: proposal.summary, mark: proposal.mark },
    ],
  }
  return prior ? replaceTask(w, item, now) : { ...w, tasks: [...w.tasks, item] }
}

export function applyJournal(
  w: Workspace,
  day: string,
  rows: JournalChoice[],
  saveReport: boolean,
  now = Date.now(),
) {
  if (dateKey(new Date(now)) !== day)
    throw Error('已跨天，请重新读取今天的记录。')
  const selected = rows.filter((row) => row.selected)
  const batch = selectedWork(day, rows)
  const seen = new Set<string>()
  let data = w
  for (const [index, row] of selected.entries()) {
    const proposal = batch.items[index]
    if (!row.source) throw Error('项目归属存在冲突，请手动选择。')
    if (
      row.reattach &&
      proposal.refs.every((ref) => data.retiredWork?.[ref] === day)
    ) {
      const retiredWork = { ...data.retiredWork }
      for (const ref of proposal.refs) delete retiredWork[ref]
      data = { ...data, retiredWork }
    }
    if (recorded(data, proposal, day))
      throw Error('这段工作已记录，请取消重复项。')
    if (row.task && seen.has(row.task.id))
      throw Error('多条记录关联到同一任务，请合并摘要后只选一条。')
    if (row.task) seen.add(row.task.id)
    const known = workReceipts(data, day)
    data = writeTask(
      data,
      row,
      { ...proposal, refs: proposal.refs.filter((id) => !known.has(id)) },
      day,
      now,
    )
  }
  let report = ''
  if (saveReport) {
    const name = day + ' · 工作日报'
    const lines = journalLines(data, day, day)
    const body = ['# ' + name, '', '## 工作记录', ...lines].join('\n')
    report = name
    let v = 1
    while (Object.hasOwn(data.reports, report) && data.reports[report] !== body)
      report = name + ' · 第 ' + ++v + ' 稿'
    data = { ...data, reports: { ...data.reports, [report]: body } }
  }
  return { data, report, count: selected.length }
}
