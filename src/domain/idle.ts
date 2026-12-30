import type { Workspace, Session } from './model.ts'
import { finishSegment } from './focus.ts'
import { same } from './cloud.ts'

export type IdleRange = { from: number; to: number }
export const idleLimit = 5 * 60000
export function idleOverlap(w: Workspace, range: IdleRange, now = Date.now()) {
  if (
    !Number.isSafeInteger(range.from) ||
    !Number.isSafeInteger(range.to) ||
    range.to - range.from < idleLimit ||
    range.to > now + 1000 ||
    range.from < 0
  )
    return 0
  const overlap = (s: Pick<Session, 'start' | 'end'>) =>
    Math.max(0, Math.min(s.end, range.to) - Math.max(s.start, range.from))
  const t = w.timer
  let ms = w.sessions.reduce((n, s) => n + overlap(s), 0)
  if (t.started !== null)
    ms += overlap({
      start: t.started,
      end: Math.min(now, t.started + t.remaining * 1000),
    })
  return Math.floor(ms / 1000)
}
// Keep sessions outside the interval untouched. Preserve post-return work,
// pause a running segment and restore the deducted seconds to the timer.
export function subtractIdle(
  w: Workspace,
  base: Workspace,
  range: IdleRange,
  now = Date.now(),
): Workspace {
  if (
    !same(w.sessions, base.sessions) ||
    !same(w.timer, base.timer) ||
    !idleOverlap(w, range, now)
  )
    throw Error('专注记录已变化，请核对后再处理。')
  const running =
    w.timer.started !== null &&
    w.timer.started < range.to &&
    w.timer.started + w.timer.remaining * 1000 > range.from
  const settled = running ? finishSegment(w, now, false) : w
  const segments: Session[] = []
  let restore = 0
  for (const [i, s] of settled.sessions.entries()) {
    const start = Math.max(s.start, range.from),
      end = Math.min(s.end, range.to)
    if (end <= start) {
      segments.push(s)
      continue
    }
    if (start > s.start) segments.push({ ...s, end: start, round: false })
    if (end < s.end) segments.push({ ...s, start: end, round: false })
    if (
      i === settled.sessions.length - 1 &&
      (running || w.timer.phase === 'done' || w.timer.phase === 'paused') &&
      s.source === w.timer.source &&
      s.taskId === w.timer.taskId &&
      (!s.taskId ||
        w.tasks.some(
          (t) => t.id === s.taskId && !t.done && t.status !== 'waiting',
        ))
    ) {
      restore = Math.floor((end - start) / 1000)
    }
  }
  const t = settled.timer
  return {
    ...settled,
    sessions: segments,
    timer:
      restore > 0
        ? {
            ...t,
            phase: 'paused',
            started: null,
            remaining: Math.min(t.minutes * 60, t.remaining + restore),
          }
        : t,
  }
}

export class IdleDetector {
  private last = 0
  private from = 0
  private scope = ''
  reset() {
    this.last = 0
    this.from = 0
    this.scope = ''
  }
  observe(
    scope: string,
    now: number,
    idleSeconds: number,
  ): IdleRange | undefined {
    if (
      !scope ||
      !Number.isFinite(idleSeconds) ||
      idleSeconds < 0 ||
      now < this.last
    ) {
      this.reset()
      return
    }
    if (this.scope !== scope) {
      this.reset()
      this.scope = scope
      this.last = now
      return
    }
    const since = now - idleSeconds * 1000
    if (idleSeconds >= 10) {
      if (!this.from) this.from = Math.max(this.last, since)
      this.last = now
      return
    }
    const from = this.from
    this.from = 0
    this.last = now
    if (from && since - from >= idleLimit) return { from, to: since }
  }
}
