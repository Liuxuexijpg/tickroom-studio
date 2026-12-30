import { insightMatch, insightTitle } from './learning.ts'
import { waitSummary } from './waiting.ts'
import type { Workspace } from './model.ts'
import { active, progressText, projectOrder } from './selectors.ts'
import { taskList, taskKeywords } from './taskList.ts'

type Result = {
  kind:
    | 'project'
    | 'task'
    | 'note'
    | 'milestone'
    | 'insight'
    | 'goal'
    | 'topic'
    | 'savedReport'
    | 'draft'
    | 'archived'
  project?: string
  id: string
  title: string
  detail: string
}

export function searchWorkspace(
  w: Workspace,
  input: string,
  includeArchived = false,
): Result[] {
  const query = input.trim().toLowerCase()
  if (!query) return []
  const groups: Result[][] = [[], [], [], []]
  function match(row: Result, content = '') {
    const name = row.title.toLowerCase()
    const rank =
      name === query
        ? 0
        : name.startsWith(query)
          ? 1
          : name.includes(query)
            ? 2
            : 3
    if (
      rank === 3 &&
      !(row.detail + ' ' + content).toLowerCase().includes(query)
    )
      return
    groups[rank].push(row)
  }
  for (const p of active(w).sort(projectOrder)) {
    match(
      {
        kind: 'project',
        id: p.id,
        title: p.name,
        detail: p.stages[p.stage] + ' · ' + progressText(w, p),
      },
      [p.block, p.delivery].join(' '),
    )
    for (const node of p.milestones || []) {
      match(
        {
          kind: 'milestone',
          id: node.id,
          project: p.id,
          title: node.title,
          detail: p.name + ' · ' + node.due,
        },
        [node.deliverable, node.criteria, node.record, node.exception].join(
          ' ',
        ),
      )
    }
  }
  for (const { task, origin, stage } of taskList(w, '', '', '')) {
    match(
      {
        kind: 'task',
        id: task.id,
        title: task.title,
        detail: [
          origin,
          stage,
          task.done ? '已完成' : task.due,
          waitSummary(task),
        ]
          .filter(Boolean)
          .join(' · '),
      },
      taskKeywords(task).join(' '),
    )
  }
  if (includeArchived)
    for (const p of w.projects.filter((p) => p.archived)) {
      match(
        {
          kind: 'archived',
          title: p.name,
          id: p.id,
          detail: '已归档 · 查看项目与历史任务',
        },
        [
          p.delivery,
          p.block,
          ...w.tasks.filter((t) => t.source === p.id).flatMap(taskKeywords),
          ...(p.milestones?.map((n) => n.title + ' ' + n.record) || []),
        ].join(' '),
      )
    }
  for (const g of w.goals || [])
    match({
      kind: 'goal',
      title: g.name,
      id: g.id,
      detail:
        (g.achievedOn ? '已达成' : '准备进度 ' + g.pct + '%') +
        ' · ' +
        (g.due || '未排期'),
    })
  for (const topic of w.topics)
    match({
      kind: 'topic',
      title: topic.name,
      id: topic.id,
      detail: '学习课题',
    })
  function excerpt(body: string) {
    const i = body.toLowerCase().indexOf(query)
    return (
      (i > 16 ? '…' : '') +
      body
        .slice(Math.max(0, i - 16), Math.max(0, i - 16) + 88)
        .replace(/\s+/g, ' ')
    )
  }
  for (const [id, body] of Object.entries(w.reports))
    match({ kind: 'savedReport', title: id, id, detail: excerpt(body) }, body)
  for (const [id, d] of Object.entries(w.reportDrafts || {}))
    match(
      { kind: 'draft', title: d.title, id, detail: excerpt(d.body) },
      d.body,
    )
  for (const [title, content] of Object.entries(w.notes)) {
    const i = content.toLowerCase().indexOf(query)
    const start = Math.max(0, i - 12)
    const detail =
      (start ? '…' : '') +
      content
        .slice(start, start + 80)
        .replace(/^#+\s*/, '')
        .replace(/\s+/g, ' ')
        .trim()
    match(
      {
        kind: 'note',
        id: title,
        title,
        detail: detail === title ? '' : detail,
      },
      content,
    )
  }
  for (const i of w.insights || []) {
    if (insightMatch(i, w, query))
      match(
        {
          kind: 'insight',
          id: i.id,
          title: insightTitle(i),
          detail: [
            i.created,
            i.friend?.name,
            i.tags,
            i.reviewOn && '复习 ' + i.reviewOn,
          ]
            .filter(Boolean)
            .join(' · '),
        },
        query,
      )
  }
  return groups.flat()
}
