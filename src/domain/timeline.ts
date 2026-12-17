import { dateKey, dayGap, offsetDate, weekStart } from './dates.ts'
import type { Project } from './model.ts'
import { asDate } from './recurrence.ts'
import { projectDates, projectStages } from './workflow.ts'

export type Scale = 'cycle' | 'week' | 'month'

export function timeRange(
  projects: Project[],
  scale: Scale,
  period: number,
  today = new Date(),
) {
  const first = weekStart(today)
  let origin = offsetDate(period * 7, first),
    days = 7
  if (scale === 'month') {
    const month = new Date(today.getFullYear(), today.getMonth() + period, 1)
    origin = dateKey(month)
    days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
  } else if (scale === 'cycle' && projects.length) {
    const dates = projects
      .flatMap((p) => [
        p.start,
        ...projectDates(p).map((d) => d.due),
        ...Object.values(p.stagePlans || {}).flatMap((d) => [d.start, d.end]),
      ])
      .sort()
    origin = dates[0]
    days = Math.max(7, dayGap(dates[dates.length - 1], origin) + 1)
  }
  const start = asDate(origin)
  const todayOffset = dayGap(dateKey(today), origin)
  const count = scale === 'week' ? 7 : Math.min(8, Math.ceil(days / 7) + 1)
  const ticks = Array.from({ length: count }, (_, i) => {
    const date = offsetDate(Math.round(((days - 1) * i) / (count - 1)), start)
    return {
      date,
      label:
        scale === 'week'
          ? '日一二三四五六'[asDate(date).getDay()] + ' ' + date.slice(8)
          : date.slice(days > 365 ? 2 : 5).replaceAll('-', '/'),
    }
  })
  return {
    origin,
    days,
    end: offsetDate(days - 1, start),
    ticks,
    today:
      todayOffset >= 0 && todayOffset < days
        ? ((todayOffset + 0.5) * 100) / days
        : null,
  }
}
export type Range = ReturnType<typeof timeRange>

export function stageRows(p: Project, range: Range) {
  const dates = projectDates(p)
  const endDate = p.due || dates.at(-1)?.due
  const duration = endDate ? Math.max(0, dayGap(endDate, p.start) + 1) : 0
  const base = dayGap(p.start, range.origin)
  return projectStages(p).map((stage, index) => {
    const plan = p.stagePlans?.[stage.id]
    const start = plan
      ? dayGap(plan.start, range.origin)
      : base + (duration * index) / p.stages.length
    const end = plan
      ? dayGap(plan.end, range.origin) + 1
      : base + (duration * (index + 1)) / p.stages.length
    const left = Math.max(0, start),
      right = Math.min(range.days, end)
    const bar =
      right > left
        ? {
            left: (100 * left) / range.days,
            width: (100 * (right - left)) / range.days,
          }
        : null
    return {
      ...stage,
      index,
      plan,
      bar,
      state:
        index === p.stage
          ? 'current'
          : index < p.stage
            ? 'previous'
            : 'upcoming',
      label: plan
        ? plan.start + ' 至 ' + plan.end
        : duration
          ? '估算排期'
          : '待排期',
    }
  })
}
export function position(date: string, range: Range) {
  const offset = dayGap(date, range.origin)
  return offset >= 0 && offset < range.days
    ? ((offset + 0.5) * 100) / range.days
    : null
}
