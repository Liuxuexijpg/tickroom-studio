import type { Task, Workspace } from './model.ts'
import { changes, merge, same, applyChanges } from './cloud.ts'

// Only offer per-task choices when neither side deleted, moved or rescheduled a repeating series.
export interface TaskCollision {
  id: string
  mine: Task
  theirs: Task
}
export function taskConflicts(
  base: Workspace,
  mine: Workspace,
  theirs: Workspace,
) {
  const original = new Map(base.tasks.map((t) => [t.id, t]))
  const remote = new Map(theirs.tasks.map((t) => [t.id, t]))
  const collisions: TaskCollision[] = []
  const clean = mine.tasks.map((t) => {
    const before = original.get(t.id),
      other = remote.get(t.id)
    if (
      !before ||
      !other ||
      before.vaultCheck ||
      other.vaultCheck ||
      t.vaultCheck ||
      Object.values(mine.knowledge || {}).some((n) =>
        n.checks?.some((x) => x.task === t.id),
      ) ||
      Object.values(theirs.knowledge || {}).some((n) =>
        n.checks?.some((x) => x.task === t.id),
      ) ||
      before.followingId ||
      other.followingId ||
      t.followingId ||
      before.repeat ||
      other.repeat ||
      t.repeat ||
      [other, t].some(
        (x) =>
          x.source !== before.source ||
          x.stageId !== before.stageId ||
          x.goalId !== before.goalId ||
          x.milestoneId !== before.milestoneId,
      ) ||
      same(t, before) ||
      same(other, before) ||
      same(t, other)
    )
      return t
    collisions.push({ id: t.id, mine: t, theirs: other })
    return before
  })
  if (!collisions.length) return null
  const rest = merge(base, { ...mine, tasks: clean }, theirs)
  if (!rest) return null
  return {
    collisions,
    resolve(local: Set<string>) {
      return applyChanges(
        rest,
        collisions
          .filter((c) => local.has(c.id))
          .map((c) => ({
            type: 'row',
            field: 'tasks',
            id: c.id,
            value: { ...c.mine },
          })),
      )
    },
  }
}

const changesLabel = {
  knowledge: '笔记引用与历史',
  templates: '项目流程模板',
  operations: '助手操作记录',
  inbox: '临时收件箱',
  nowOnly: '首页视图',
  practice: '小步学习',
  tasks: '任务',
  projects: '项目',
  goals: '目标',
  topics: '课题',
  insights: '随手记',
  notes: '笔记',
  reports: '报告',
  reportDrafts: '报告草稿',
  retiredWork: '已处理片段',
  reviews: '复盘',
  drafts: '草稿',
  noteLinks: '笔记关联',
  timer: '计时',
  sessions: '专注记录',
  dark: '主题',
  seedDay: '日期',
  studyTopic: '当前课题',
  obsidianVault: '笔记库',
  shirt: '外观',
}

export function differenceSummary(base: Workspace, next: Workspace) {
  const patch = changes(base, next)
  const title = new Map(base.tasks.map((t) => [t.id, t.title]))
  const counts = new Map<string, number>()
  const names: string[] = []
  for (const c of patch) {
    if (c.type === 'row' && c.field === 'tasks' && names.length < 2) {
      const task = c.value?.title || title.get(c.id)
      if (task)
        names.push(
          (c.value ? (title.has(c.id) ? '修改' : '新增') : '删除') +
            '「' +
            String(task).slice(0, 36) +
            '」',
        )
    } else {
      const label = changesLabel[c.field]
      counts.set(label, (counts.get(label) || 0) + 1)
    }
  }
  return (
    [...names, ...Array.from(counts, ([k, v]) => k + ' ' + v + ' 项')].join(
      '、',
    ) || '无更改'
  )
}
