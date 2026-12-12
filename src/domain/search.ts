import type { Workspace } from './model.ts'
import { active, projectOrder } from './selectors.ts'
import { taskList } from './taskList.ts'

type Result = {
  kind: 'project' | 'task' | 'note' | 'milestone'
  project?: string
  id: string
  title: string
  detail: string
}

export function searchWorkspace(w: Workspace, input: string): Result[] {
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
        detail: p.stages[p.stage] + ' · ' + p.progress + '%',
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
        node.deliverable,
      )
    }
  }
  for (const { task, origin, stage } of taskList(w, '', '', '')) {
    match(
      {
        kind: 'task',
        id: task.id,
        title: task.title,
        detail: [origin, stage, task.done ? '已完成' : task.due]
          .filter(Boolean)
          .join(' · '),
      },
      task.description,
    )
  }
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
  return groups.flat()
}
