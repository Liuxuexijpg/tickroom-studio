import type { Workspace, Timer } from './model.ts'
import { dateKey, weekStart } from './dates.ts'
export function remaining(timer: Timer, now: number) {
  if (timer.started === null) return timer.remaining
  return Math.max(
    0,
    timer.remaining - Math.floor(Math.max(0, now - timer.started) / 1000),
  )
}
export function finishSegment(
  w: Workspace,
  now: number,
  end: boolean,
): Workspace {
  const t = w.timer
  if (t.started === null) {
    return end
      ? {
          ...w,
          timer: {
            ...t,
            phase: 'idle',
            remaining: t.minutes * 60,
            started: null,
          },
        }
      : w
  }
  const left = remaining(t, now),
    used = t.remaining - left,
    stop = t.started + used * 1000
  return {
    ...w,
    sessions:
      used > 0
        ? [
            ...w.sessions,
            {
              source: t.source,
              start: t.started,
              end: stop,
              round: left === 0,
            },
          ]
        : w.sessions,
    timer: {
      ...t,
      started: null,
      remaining: end && left > 0 ? t.minutes * 60 : left,
      phase: left === 0 ? 'done' : end ? 'idle' : 'paused',
    },
  }
}
const baseline: Record<string, [number, number]> = {
  p1: [50, 610],
  p2: [0, 180],
  p3: [35, 300],
  s1: [30, 200],
  s2: [0, 60],
}
export function minutesFor(
  w: Workspace,
  id: string,
  week = false,
  now = Date.now(),
) {
  const date = new Date(now),
    start = week
      ? weekStart(date)
      : new Date(date.getFullYear(), date.getMonth(), date.getDate()),
    valid = week
      ? dateKey(weekStart(new Date(w.seedDay + 'T12:00:00'))) === dateKey(start)
      : w.seedDay === dateKey(date)
  const sourceExists =
    w.projects.some((p) => p.id === id) || w.topics.some((t) => t.id === id)
  let ms =
    (valid && sourceExists ? baseline[id]?.[week ? 1 : 0] || 0 : 0) * 60000
  for (const it of w.sessions)
    if (it.source === id)
      ms += Math.max(0, Math.min(it.end, now) - Math.max(it.start, +start))
  const t = w.timer
  if (t.started !== null && t.source === id)
    ms += Math.max(
      0,
      Math.min(now, t.started + t.remaining * 1000) -
        Math.max(t.started, +start),
    )
  return ms / 60000
}
export function rounds(w: Workspace, now = Date.now()) {
  const date = dateKey(new Date(now))
  return (
    (w.seedDay === date
      ? w.projects.filter((p) => p.id === 'p1' || p.id === 'p3').length +
        Number(w.topics.some((t) => t.id === 's1'))
      : 0) +
    w.sessions.filter((s) => s.round && dateKey(new Date(s.end)) === date)
      .length
  )
}
