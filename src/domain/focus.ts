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
              taskId: t.taskId,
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
export function minutesFor(
  w: Workspace,
  id: string,
  week: boolean | 'all' = false,
  now = Date.now(),
  taskId?: string,
) {
  return elapsedMinutes(w, week, now, (it) =>
    taskId ? it.taskId === taskId : it.source === id,
  )
}
export function areaTimes(w: Workspace, week = true, now = Date.now()) {
  const study = new Set(['study', ...w.topics.map((t) => t.id)])
  return {
    work: elapsedMinutes(
      w,
      week,
      now,
      (t) => !study.has(t.source) && t.source !== 'life',
    ),
    study: elapsedMinutes(w, week, now, (t) => study.has(t.source)),
    life: minutesFor(w, 'life', week, now),
  }
}

function elapsedMinutes(
  w: Workspace,
  week: boolean | 'all',
  now: number,
  matches: (it: Pick<Timer, 'source' | 'taskId'>) => boolean,
) {
  const date = new Date(now),
    start =
      week === 'all'
        ? new Date(0)
        : week
          ? weekStart(date)
          : new Date(date.getFullYear(), date.getMonth(), date.getDate())
  let ms = 0
  for (const it of w.sessions)
    if (matches(it))
      ms += Math.max(0, Math.min(it.end, now) - Math.max(it.start, +start))
  const t = w.timer
  if (t.started !== null && matches(t))
    ms += Math.max(
      0,
      Math.min(now, t.started + t.remaining * 1000) -
        Math.max(t.started, +start),
    )
  return ms / 60000
}
export function rounds(w: Workspace, now = Date.now()) {
  const date = dateKey(new Date(now))
  return w.sessions.filter((s) => s.round && dateKey(new Date(s.end)) === date)
    .length
}
