import type { Task } from './model.ts'
import { dateKey, dayGap, offsetDate } from './dates.ts'

export const asDate = (key: string) => new Date(key + 'T12:00:00')

export function endOfMonth(month: string) {
  const d = asDate(month + '-01')
  return dateKey(new Date(d.getFullYear(), d.getMonth() + 1, 0))
}

// The first occurrence strictly after the scheduled date and on or after the lower bound.
export function nextDate(
  task: Pick<Task, 'due' | 'repeat' | 'anchorDay'>,
  from: string,
) {
  const { due, repeat } = task
  if (!due || !repeat) return ''
  const base = asDate(due)
  const min = from > due ? from : offsetDate(1, base)
  const target = asDate(min)
  if (repeat === 'monthly') {
    const day = task.anchorDay || base.getDate()
    const month = (offset: number) => {
      const y = target.getFullYear(),
        m = target.getMonth() + offset
      return dateKey(
        new Date(y, m, Math.min(day, new Date(y, m + 1, 0).getDate())),
      )
    }
    return month(0) >= min ? month(0) : month(1)
  }
  if (repeat === 'weekly')
    return offsetDate(7 * Math.ceil(dayGap(min, due) / 7), base)
  if (repeat === 'weekdays' && [0, 6].includes(target.getDay()))
    return offsetDate(target.getDay() === 6 ? 2 : 1, target)
  return min
}

export function nextOccurrence(task: Task, from: string) {
  if (!task.due || !task.repeat || task.followingId) return ''
  return nextDate(
    { ...task, due: task.scheduledDue || task.due },
    from > task.due ? from : offsetDate(1, asDate(task.due)),
  )
}
export function followUp(task: Task, today: string): Task | undefined {
  const origin = task.scheduledDue || task.due
  const due = nextOccurrence(task, today)
  if (!due) return
  return {
    ...task,
    id: crypto.randomUUID(),
    due,
    anchorDay:
      task.repeat === 'monthly'
        ? task.anchorDay || asDate(origin).getDate()
        : undefined,
    done: false,
    status: 'todo',
    waiting: undefined,
    completedOn: undefined,
    workLog: undefined,
    workStamps: undefined,
    practice: undefined,
    vaultCheck: undefined,
    scheduledDue: undefined,
    dependsOn: undefined,
    dependencyHold: undefined,
    plannedEnd: undefined,
    parentId: undefined,
    plannedFor: undefined,
    plannedTime: undefined,
    scheduleHistory: undefined,
    skippedDates: undefined,
  }
}
