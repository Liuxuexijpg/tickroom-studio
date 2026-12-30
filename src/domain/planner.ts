import { z } from 'zod'
import { dateKey, dayGap, offsetDate } from './dates.ts'
import {
  followOnly,
  agendaEntries,
  effectiveDate,
  onCalendar,
} from './agenda.ts'
import { asDate } from './recurrence.ts'
import { active } from './selectors.ts'
import type { Area, Goal, PlanWindow, Priority, Workspace } from './model.ts'

export const defaultWindow: PlanWindow = {
  weekdays: [1, 2, 3, 4, 5, 6],
  startTime: '19:30',
  endTime: '21:00',
  avoidDeliveries: true,
  spread: true,
}
export interface PlanTarget {
  id?: string
  name: string
  area: Area
  priority: Priority
  deadline: string
  source: string
  start: string
  autoProgress: boolean
  window: PlanWindow
}
export interface Step {
  title: string
  minutes: number
  description: string
  taskId?: string
}
export interface Scheduled extends Step {
  due: string
  time: string
}
export interface Block {
  title: string
  from: number
  to: number
  taskId: string
}
interface Day {
  due: string
  blocks: Block[]
  guards: string[]
  reserve: number
}
export function toMinutes(time: string) {
  const [hours, minutes] = time.split(':').map(Number)
  return hours * 60 + minutes
}
export const fromMinutes = (t: number) =>
  String(Math.floor(t / 60)).padStart(2, '0') +
  ':' +
  String(t % 60).padStart(2, '0')
export const timeNow = (date: Date) => date.getHours() * 60 + date.getMinutes()
const validTime = (s: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s)
const validDate = (s: string) => z.iso.date().safeParse(s).success
export function targetError(target: PlanTarget, now = new Date()) {
  const { start, deadline, window: w } = target
  if (!target.name.trim() || target.name.trim().length > 100)
    return '请填写 1 至 100 字的目标名称。'
  if (!validDate(start) || start < dateKey(now)) return '开始日期不能早于今天。'
  if (!(validDate(deadline) || /^\d{4}-(0[1-9]|1[0-2])$/.test(deadline)))
    return '请填写目标截止日期或月份。'
  const gap = dayGap(effectiveDate(deadline), start)
  if (gap < 0) return '截止日期早于开始日期，请调整规划范围。'
  if (gap > 1095) return '一次最多排期三年，建议先规划较近的里程碑。'
  if (!w.weekdays.length) return '至少选择一个可用星期。'
  if (
    !validTime(w.startTime) ||
    !validTime(w.endTime) ||
    toMinutes(w.endTime) - toMinutes(w.startTime) < 5
  )
    return '结束时间须比开始时间至少晚 5 分钟，暂不支持跨天。'
  return ''
}

const aiStep = z.object({
  title: z.string().trim().min(1).max(100),
  minutes: z.number().int().min(5).max(720),
  description: z.string().trim().max(1200).default(''),
})
export function parseSteps(steps: unknown): Step[] {
  const result = z.array(aiStep).min(1).max(60).safeParse(steps)
  if (!result.success)
    throw Error(
      '拆解结果无效。请重试或用本地模板，每步需有标题和 5 至 720 分钟的时长。',
    )
  return result.data
}

export function templateSteps(target: PlanTarget, perWeek = 0): Step[] {
  const name = target.name.trim()
  const titles = /雅思|托福|英语/.test(name)
    ? [
        '做一套限时摸底题，记录各项差距',
        '确认可选考期、报名要求与个人安排',
        '完成一组听力训练并复听错题',
        '限时完成一篇阅读并复盘定位词',
        '完成一篇写作并修改论证结构',
        '录制一次口语练习，标记停顿与表达问题',
        '按题型整理错题，确定下一轮重点',
        '分项完成模拟测验，复查薄弱点',
        '核对考试时间、证件与出行安排',
      ]
    : /结婚|婚礼|婚宴/.test(name)
      ? [
          '共同确认日期范围、预算和人数',
          '列出场地候选并核对可用日期',
          '确认场地、服务与付款节点',
          '整理邀请名单及交通住宿需求',
          '核对服装、影像与物料清单',
          '和参与人核对当天流程和分工',
          '完成最终确认，保留机动时间',
        ]
      : target.area === 'study'
        ? [
            '列出学习范围，做一次现状自测',
            '划分专题并选定练习材料',
            '完成第一组练习并记录难点',
            '围绕难点开展第二轮练习',
            '独立完成一次模拟或作品',
            '复查成果并整理复习清单',
          ]
        : target.area === 'work'
          ? [
              '确认交付范围与验收标准',
              '梳理依赖、负责人及风险',
              '完成首个可验收版本',
              '核对测试结果与问题清单',
              '提交交付材料并确认后续安排',
            ]
          : [
              '列出目标的完成条件',
              '核对时间、预算和所需材料',
              '完成首个具体步骤并记录结果',
              '检查剩余事项，处理未决问题',
              '核对结果并整理后续安排',
            ]
  const capacity =
    toMinutes(target.window.endTime) - toMinutes(target.window.startTime)
  const total = Math.min(
    60,
    Math.ceil(
      ((dayGap(effectiveDate(target.deadline), target.start) + 1) * perWeek) /
        7,
    ),
  )
  if (target.area === 'study' && total > titles.length) {
    const start = titles.slice(0, 2),
      end = titles.slice(-2)
    const practice = titles.slice(2, -2)
    const middle = Array.from(
      { length: total - 4 },
      (_, i) =>
        '第 ' +
        (Math.floor(i / practice.length) + 1) +
        ' 轮 · ' +
        practice[i % practice.length],
    )
    titles.splice(0, titles.length, ...start, ...middle, ...end)
  }
  return titles.map((t, i) => ({
    title: t,
    minutes: Math.min(capacity, i === 0 || i === titles.length - 1 ? 25 : 45),
    description: '',
  }))
}
export function linkedTasks(w: Workspace, goalId?: string) {
  return goalId ? w.tasks.filter((t) => t.goalId === goalId) : []
}
export function movableTasks(w: Workspace, goalId?: string) {
  const hidden = new Set(w.projects.filter((p) => p.archived).map((p) => p.id))
  return linkedTasks(w, goalId)
    .filter(
      (t) =>
        !t.done &&
        !t.repeat &&
        t.status === 'todo' &&
        !hidden.has(t.source) &&
        !(
          w.timer.taskId === t.id &&
          ['running', 'paused'].includes(w.timer.phase)
        ),
    )
    .sort(
      (a, b) =>
        (a.due || '9999').localeCompare(b.due || '9999') ||
        (a.time || '').localeCompare(b.time || ''),
    )
}
export function stepsFromPending(w: Workspace, id?: string): Step[] {
  return movableTasks(w, id).map((t) => ({
    title: t.title,
    description: t.description || '',
    minutes: t.estimateMinutes || 30,
    taskId: t.id,
  }))
}
export function withProgress(w: Workspace) {
  if (!w.goals?.some((g) => g.autoProgress)) return w
  let changed = false
  const goals = w.goals.map((g) => {
    if (!g.autoProgress) return g
    const tasks = linkedTasks(w, g.id)
    const completed = tasks.filter((t) => t.done).length
    const pct = tasks.length ? Math.floor((completed * 100) / tasks.length) : 0
    if (pct === g.pct) return g
    changed = true
    return { ...g, pct }
  })
  return changed ? { ...w, goals } : w
}

function calendar(
  w: Workspace,
  start: string,
  length: number,
  exclude: Set<string>,
) {
  const first = asDate(start)
  // Include the preceding day so a fixed task spanning midnight still reserves time.
  const dates = Array.from({ length: length + 1 }, (_, i) =>
    offsetDate(i - 1, first),
  )
  const entries = agendaEntries(w).filter(
    (r) =>
      r.kind !== 'insight' &&
      r.kind !== 'goal' &&
      (!r.task || !exclude.has(r.id)),
  )
  const grid = onCalendar(entries, dates)
  const schedule = new Map<string, Day>()
  for (const d of dates)
    schedule.set(d, { due: d, blocks: [], guards: [], reserve: 0 })
  for (const [index, due] of dates.entries()) {
    const day = schedule.get(due)!
    for (const entry of grid.get(due) || []) {
      if (followOnly(entry)) continue
      if (!entry.task) {
        day.guards.push(entry.title)
        continue
      }
      const t = entry.task
      const length = t.estimateMinutes || 30
      if (!t.time) {
        day.reserve += length
        continue
      }
      const from = toMinutes(t.time)
      day.blocks.push({
        taskId: t.id,
        title: t.title,
        from,
        to: Math.min(from + length, 1440),
      })
      if (from + length > 1440) {
        const next = schedule.get(dates[index + 1])
        next?.blocks.push({
          taskId: t.id,
          title: t.title,
          from: 0,
          to: from + length - 1440,
        })
      }
    }
    day.blocks.sort((a, b) => a.from - b.from)
  }
  schedule.delete(dates[0])
  return schedule
}
interface Range {
  from: number
  to: number
}
function slots(day: Day, win: PlanWindow, now: Date) {
  if (
    !win.weekdays.includes(asDate(day.due).getDay()) ||
    (day.guards.length && win.avoidDeliveries)
  )
    return []
  const from = toMinutes(win.startTime),
    end = toMinutes(win.endTime)
  let cursor =
    day.due === dateKey(now)
      ? Math.max(from, Math.ceil((timeNow(now) + 1) / 5) * 5)
      : from
  const ranges: Range[] = []
  for (const block of day.blocks) {
    if (block.from >= end) break
    if (block.from > cursor) ranges.push({ from: cursor, to: block.from })
    cursor = Math.max(cursor, block.to)
  }
  if (cursor < end) ranges.push({ from: cursor, to: end })
  // Untimed items consume capacity, without pretending we know their exact start.
  let reserve = day.reserve
  for (let i = ranges.length - 1; i >= 0 && reserve > 0; i--) {
    const used = Math.min(reserve, ranges[i].to - ranges[i].from)
    ranges[i].to -= used
    reserve -= used
  }
  return ranges.filter((s) => s.to > s.from)
}
function available(w: Workspace, target: PlanTarget, steps: Step[], now: Date) {
  const length = 1 + dayGap(effectiveDate(target.deadline), target.start)
  const exclude = new Set(
    steps.flatMap((step) => (step.taskId ? [step.taskId] : [])),
  )
  const days = calendar(w, target.start, length, exclude)
  const free = Array.from(days.values(), (day) => ({
    date: day.due,
    times: slots(day, target.window, now),
  }))
  return { days, free }
}
function fits(step: Step) {
  return (
    Number.isInteger(step.minutes) && step.minutes >= 5 && step.minutes <= 720
  )
}
export function schedule(
  w: Workspace,
  target: PlanTarget,
  steps: Step[],
  now = new Date(),
) {
  const error = targetError(target, now)
  if (error) throw Error(error)
  const { days, free } = available(w, target, steps, now)
  const pool = free.flatMap((d) => d.times.map((t) => ({ date: d.date, ...t })))
  function pack(spread: boolean): Scheduled[] {
    const open = free.filter((day) => day.times.length > 0)
    let pos = 0,
      after = 0
    return steps.map((s, index) => {
      const dateIndex =
        spread && steps.length > 1
          ? Math.floor((index * (open.length - 1)) / (steps.length - 1))
          : 0
      const ideal = open[dateIndex]?.date || target.start
      let chosen = -1
      if (fits(s))
        for (let i = pos; i < pool.length; i++) {
          const slot = pool[i]
          if (slot.date < ideal) continue
          if (
            slot.to - Math.max(slot.from, i === pos ? after : 0) >=
            s.minutes
          ) {
            chosen = i
            break
          }
        }
      if (chosen < 0) return { ...s, due: '', time: '' }
      const slot = pool[chosen],
        start = Math.max(slot.from, chosen === pos ? after : 0)
      pos = chosen
      after = start + s.minutes
      return { ...s, due: slot.date, time: fromMinutes(start) }
    })
  }
  // A preferred spread must never make a feasible deadline impossible.
  let planned = pack(false)
  if (target.window.spread) {
    const balanced = pack(true)
    if (balanced.every((s) => s.due)) planned = balanced
    else if (planned.every((s) => s.due)) {
      // Pull the last feasible tasks toward the end without reversing dependencies.
      let ceiling = Number.POSITIVE_INFINITY
      for (let i = planned.length - 1; i >= 0; i--) {
        const step = planned[i]
        const desired = balanced[i]
        if (
          desired.due &&
          desired.due + desired.time >= step.due + step.time &&
          dayGap(desired.due, target.start) * 1440 +
            toMinutes(desired.time) +
            step.minutes <=
            ceiling
        )
          planned[i] = desired
        ceiling =
          dayGap(planned[i].due, target.start) * 1440 +
          toMinutes(planned[i].time)
      }
    }
  }
  return {
    planned,
    protectedDates: [...days.values()]
      .filter((d) => d.guards.length && target.window.avoidDeliveries)
      .map((d) => d.due),
    freeDays: free.filter((d) => d.times.length).length,
    freeMinutes: pool.reduce((a, s) => a + s.to - s.from, 0),
  }
}
export function planErrors(
  w: Workspace,
  target: PlanTarget,
  steps: Scheduled[],
  now = new Date(),
) {
  const error = targetError(target, now)
  if (error) return steps.map(() => error)
  const { days, free } = available(w, target, steps, now)
  const eligible = new Map(movableTasks(w, target.id).map((t) => [t.id, t]))
  const seen = new Set<string>()
  const errors = steps.map((s, index) => {
    if (!s.title.trim() || s.title.length > 100 || !fits(s))
      return '请填写标题和 5 至 720 分钟的时长'
    if (s.taskId) {
      const task = eligible.get(s.taskId)
      if (!task || seen.has(s.taskId) || task.title !== s.title)
        return '原任务已变化，请重新读取'
      seen.add(s.taskId)
    }
    if (!s.due || !s.time) return '没有排入空档，请缩短时长或增加可用时间'
    const day = days.get(s.due)
    if (!day || !validTime(s.time)) return '超出规划日期'
    if (day.guards.length && target.window.avoidDeliveries)
      return '交付日 · ' + day.guards[0]
    if (!target.window.weekdays.includes(asDate(s.due).getDay()))
      return '当天未开放'
    const start = toMinutes(s.time),
      end = start + s.minutes
    if (s.due === dateKey(now) && start <= timeNow(now)) return '开始时间已过'
    const overlap = day.blocks.find((b) => b.from < end && b.to > start)
    if (overlap) return '与「' + overlap.title + '」重叠'
    if (
      !free[dayGap(s.due, target.start)].times.some(
        (slot) => slot.from <= start && slot.to >= end,
      )
    )
      return day.reserve ? '时段不足，已为未定时任务预留时间' : '不在可用时段内'
    if (
      index > 0 &&
      steps[index - 1].due &&
      s.due + s.time < steps[index - 1].due + steps[index - 1].time
    )
      return '应排在上一步之后'
    return ''
  })
  for (let i = 0; i < steps.length; i++) {
    const a = steps[i]
    if (!a.time || !a.due) continue
    for (let j = i + 1; j < steps.length; j++) {
      const b = steps[j]
      if (b.due !== a.due || !b.time) continue
      const x = toMinutes(a.time),
        y = toMinutes(b.time)
      if (x < b.minutes + y && y < a.minutes + x) {
        errors[i] ||= '与第 ' + (j + 1) + ' 步重叠'
        errors[j] ||= '与第 ' + (i + 1) + ' 步重叠'
      }
    }
  }
  return errors
}
export function commitSchedule(
  w: Workspace,
  target: PlanTarget,
  steps: Scheduled[],
  now = new Date(),
): Workspace {
  if (
    !steps.length ||
    steps.length > 200 ||
    targetError(target, now) ||
    planErrors(w, target, steps, now).some(Boolean)
  )
    throw Error('计划尚有冲突，请检查排期。')
  const existing = w.goals?.find((g) => g.id === target.id)
  if (target.id && !existing) throw Error('原目标已删除，请重新规划。')
  if (
    target.source !== target.area &&
    !(
      target.area === 'study'
        ? w.topics
        : target.area === 'work'
          ? active(w)
          : []
    ).some((t) => t.id === target.source)
  )
    throw Error('请选择有效的来源。')
  const goal: Goal = {
    achievedOn: existing?.achievedOn ?? '',
    id: target.id || crypto.randomUUID(),
    name: target.name.trim(),
    pct: existing?.pct || 0,
    due: target.deadline,
    area: target.area,
    priority: target.priority,
    autoProgress: target.autoProgress,
    planWindow: target.window,
  }
  const moves = new Map(steps.filter((s) => s.taskId).map((s) => [s.taskId, s]))
  const tasks = w.tasks.map((t) => {
    const step = moves.get(t.id)
    return step
      ? { ...t, due: step.due, time: step.time, estimateMinutes: step.minutes }
      : t
  })
  for (const step of steps) {
    if (step.taskId) continue
    tasks.push({
      id: crypto.randomUUID(),
      goalId: goal.id,
      title: step.title.trim(),
      description: step.description,
      area: target.area,
      source: target.source,
      priority: target.priority,
      estimateMinutes: step.minutes,
      due: step.due,
      time: step.time,
      status: 'todo',
      done: false,
    })
  }
  return withProgress({
    ...w,
    goals: existing
      ? w.goals?.map((g) => (g.id === goal.id ? goal : g))
      : [...(w.goals || []), goal],
    tasks,
  })
}

export function scheduleConflicts(w: Workspace, start: string, count: number) {
  const result: { date: string; first: Block; second: Block }[] = []
  for (const [date, day] of calendar(w, start, count, new Set())) {
    for (let i = 0; i < day.blocks.length; i++) {
      const first = day.blocks[i]
      for (
        let j = i + 1;
        j < day.blocks.length && day.blocks[j].from < first.to;
        j++
      ) {
        result.push({ date, first, second: day.blocks[j] })
        if (result.length === 100) return result
      }
    }
  }
  return result
}
export function taskClashes(
  w: Workspace,
  due: string,
  time: string,
  minutes: number,
  id?: string,
) {
  if (!validDate(due) || !validTime(time)) return []
  const start = toMinutes(time),
    end = start + minutes
  const days = calendar(w, due, end > 1440 ? 2 : 1, new Set(id ? [id] : []))
  const hits = new Set<string>()
  for (const day of days.values()) {
    const offset = day.due === due ? 0 : 1440
    for (const block of day.blocks)
      if (block.from + offset < end && block.to + offset > start)
        hits.add(block.title)
  }
  return [...hits]
}
