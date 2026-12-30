import type { Task, Workspace } from './model.ts'
import { dateKey } from './dates.ts'

// Called once at the interactive save boundary. Imported snapshots are left intact.
export function trackDates(w: Workspace, result: Workspace, today = dateKey()) {
  if (result.tasks === w.tasks) return result
  const old = new Map(w.tasks.map((t) => [t.id, t]))
  // Delete and undo guard against intervening task edits by checking list identity.
  let changed = false
  const tasks = result.tasks.map((t) => {
    const prev = old.get(t.id)
    if (
      !prev ||
      prev === t ||
      prev.done ||
      t.done ||
      prev.repeat ||
      t.repeat ||
      (prev.plannedFor === t.plannedFor && prev.due === t.due)
    )
      return t
    const history: NonNullable<Task['scheduleHistory']> = [
      ...(prev.scheduleHistory || []),
    ]
    if (prev.due !== t.due)
      history.push({ day: today, field: 'due', from: prev.due, to: t.due })
    if (prev.plannedFor !== t.plannedFor)
      history.push({
        day: today,
        field: 'plan',
        from: prev.plannedFor || '',
        to: t.plannedFor || '',
      })
    changed = true
    return { ...t, scheduleHistory: history.slice(-30) }
  })
  return changed ? { ...result, tasks } : result
}
