import type { Task, Workspace } from './model.ts'
import { merge, same, applyChanges } from './cloud.ts'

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
