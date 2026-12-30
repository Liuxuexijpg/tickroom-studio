import { z } from 'zod'
import { dateKey, offsetDate, weekStart } from './dates.ts'
import { asDate } from './recurrence.ts'
import {
  areas,
  itemTypes,
  type Area,
  type Workspace,
  type Dialog,
} from './model.ts'
import { active } from './selectors.ts'

export const kinds = { task: '任务', goal: '目标', milestone: '验收节点' }
const itemTypeKeys = Object.keys(itemTypes) as (keyof typeof itemTypes)[]
const item = z.object({
  deliverable: z.string().trim().max(150).default(''),
  criteria: z.string().trim().max(1500).default(''),
  itemType: z.enum(itemTypeKeys).default('task'),
  title: z.string().trim().min(1).max(100),
  kind: z.enum(['task', 'goal', 'milestone']).default('task'),
  area: z.enum(['work', 'study', 'life']).default('work'),
  priority: z.enum(['high', 'medium', 'low']).default('medium'),
  due: z
    .union([
      z.iso.date(),
      z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
      z.literal(''),
    ])
    .default(''),
  time: z
    .union([z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), z.literal('')])
    .default(''),
  repeat: z.enum(['', 'daily', 'weekly', 'monthly', 'weekdays']).default(''),
  source: z.string().max(100).default(''),
})
export type Plan = z.infer<typeof item>
const batch = z.array(item).min(1).max(20)

export function sourceArea(w: Workspace, source: string): Area {
  if (Object.hasOwn(areas, source)) return source as Area
  return w.topics.some((t) => t.id === source) ? 'study' : 'work'
}

export function preparePlans(w: Workspace, input: unknown): Plan[] {
  const parsed = batch.safeParse(input)
  if (!parsed.success)
    throw Error(
      '请检查日期和时间格式，每次可整理 1 至 20 条，每条标题不超过 100 字。',
    )
  return parsed.data.map((p) => {
    const projects = active(w)
    const options =
      p.kind === 'milestone' ? projects : [...projects, ...w.topics]
    const matches = options.filter((x) =>
      p.source ? x.name === p.source : p.title.includes(x.name),
    )
    const match = matches.length === 1 ? matches[0].id : ''
    if (p.kind === 'milestone')
      return { ...p, source: match, area: 'work', priority: 'high' }
    if (p.kind === 'goal') return { ...p, source: p.area }
    return {
      ...p,
      source: match || p.area,
      area: match ? sourceArea(w, match) : p.area,
    }
  })
}

export function planIssue(w: Workspace, p: Plan) {
  if (p.title.trim().length > 100) return '事项名称最多 100 字。'
  if (!item.safeParse(p).success) return '请检查名称、日期及时间。'
  if (p.kind === 'milestone') {
    if (!active(w).some((x) => x.id === p.source))
      return '请选择验收节点所属项目。'
    if (p.title.trim().length > 60) return '验收节点名称最多 60 字。'
    if (!p.due) return '请选择验收日期。'
    if (!p.deliverable.trim()) return '请补充验收交付物。'
  }
  if (p.kind !== 'goal' && p.due.length === 7)
    return '请选择具体日期，或改为按月规划的目标。'
  if (p.kind === 'task') {
    if (
      !Object.hasOwn(areas, p.source) &&
      ![...active(w), ...w.topics].some((x) => x.id === p.source)
    )
      return '请重新选择任务来源。'
    if (!p.due && (p.time || p.repeat))
      return '请为定时或重复任务选择开始日期。'
    if (p.repeat === 'weekdays' && [0, 6].includes(asDate(p.due).getDay()))
      return '工作日重复请从周一至周五开始。'
  }
  if (p.kind !== 'task' && (p.repeat || p.time))
    return '只有任务可以设置时间和重复，请调整类型。'
  return ''
}

export function applyPlans(w: Workspace, plans: Plan[]): Workspace {
  if (!batch.safeParse(plans).success || plans.some((p) => planIssue(w, p)))
    return w
  const result = { ...w, tasks: [...w.tasks], goals: [...(w.goals || [])] }
  for (const p of plans) {
    const id = crypto.randomUUID()
    const title = p.title.trim()
    if (p.kind === 'goal') {
      result.goals.push({
        id,
        name: title,
        pct: 0,
        due: p.due,
        area: p.area,
        priority: p.priority,
      })
    } else if (p.kind === 'milestone') {
      result.projects = result.projects.map((project) =>
        project.id === p.source
          ? {
              ...project,
              milestones: [
                ...(project.milestones || []),
                {
                  id,
                  title,
                  due: p.due,
                  result: 'pending',
                  formal: true,
                  criteria: p.criteria.trim(),
                  deliverable: p.deliverable.trim(),
                  record: '',
                },
              ],
            }
          : project,
      )
    } else {
      result.tasks.push({
        id,
        title,
        source: p.source,
        area: sourceArea(w, p.source),
        priority: p.priority,
        due: p.due,
        itemType: sourceArea(w, p.source) === 'work' ? p.itemType : 'task',
        time: p.time || undefined,
        repeat: p.repeat || undefined,
        status: 'todo',
        done: false,
      })
    }
  }
  return result
}

// Convert only numbers with date or time units. Keep the weekday in 周三九点 untouched.
function normalizeWhen(input: string) {
  const digits = '零一二三四五六七八九'
  return input.replace(
    /(?<!周|星期)[〇零一二两三四五六七八九十]{1,3}(?=\s*(?:月|日|号|点|时|分))/g,
    (raw, offset: number) => {
      const context = input.slice(0, offset).trim()
      const unit = input.slice(offset + raw.length).trimStart()[0]
      if (unit === '分' && !/[点时]$/.test(context)) return raw
      if ((unit === '日' || unit === '号') && !/月$/.test(context)) return raw
      if (
        unit === '时' &&
        input
          .slice(offset + raw.length)
          .trimStart()
          .startsWith('时间')
      )
        return raw
      if (
        raw === '一' &&
        unit === '点' &&
        context &&
        !/(?:今[晚天日]|明[晚早天]|后天|午|上|早|晚|每天|[日号]|[周期][一二三四五六日天]|提醒我)$/.test(
          context,
        )
      )
        return raw
      const value = raw.replaceAll('两', '二').replaceAll('〇', '零')
      const parts = value.split('十')
      if (parts.length === 1) {
        if (value.length > 1 && !value.startsWith('零')) return raw
        return Array.from(value, (n) => digits.indexOf(n)).join('')
      }
      if (parts.length !== 2 || parts.some((n) => n.length > 1)) return raw
      return String(
        (parts[0] ? digits.indexOf(parts[0]) : 1) * 10 +
          (parts[1] ? digits.indexOf(parts[1]) : 0),
      )
    },
  )
}

function parseWhen(s: string, today: string, repeat: Plan['repeat']) {
  const base = asDate(today)
  const timeMatch = s.match(
    /(早上|上午|下午|晚上|中午|早|晚)?\s*(\d{1,2})\s*(?:[点时](半|\d{1,2})?分?|[:：](\d{2}))/,
  )
  let time = ''
  if (timeMatch) {
    let hour = Number(timeMatch[2])
    if (/下|晚|中/.test(timeMatch[1] || '') && hour < 12) hour += 12
    time =
      String(hour).padStart(2, '0') +
      ':' +
      (timeMatch[3] === '半'
        ? '30'
        : (timeMatch[3] || timeMatch[4] || '00').padStart(2, '0'))
  }
  const specified = s.match(
    /(\d{4}-\d{2}(?:-\d{2})?)|(?:(明年|今年|\d{4}年)?(\d{1,2})月份?(?:(\d{1,2})[日号])?)/,
  )
  let due = ''
  let token = ''
  if (specified) {
    token = specified[0]
    const year =
      specified[2]?.match(/\d{4}/)?.[0] ||
      base.getFullYear() + Number(specified[2] === '明年')
    due =
      specified[1] ||
      year +
        '-' +
        specified[3].padStart(2, '0') +
        (specified[4] ? '-' + specified[4].padStart(2, '0') : '')
    if (
      due.length === 7 &&
      /^\s*(之前|以前|前)/.test(s.slice((specified.index || 0) + token.length))
    ) {
      const end = asDate(due + '-01')
      due = offsetDate(-1, end)
    }
  } else {
    const relative = s.match(/今天|今日|今晚|明天|明早|明晚|后天/)
    const week = s.match(/(每|下|本|这)?(?:周|星期)([一二三四五六日天])/)
    const month = s.match(/每月(\d{1,2})[号日]/)
    if (relative) {
      token = relative[0]
      due = offsetDate(
        token.startsWith('后') ? 2 : token.startsWith('明') ? 1 : 0,
        base,
      )
    } else if (week) {
      token = week[0]
      const index = '一二三四五六日'.indexOf(week[2] === '天' ? '日' : week[2])
      due = offsetDate(index + (week[1] === '下' ? 7 : 0), weekStart(base))
      if (due < today && !['本', '这'].includes(week[1]))
        due = offsetDate(7, asDate(due))
    } else if (month) {
      token = month[0]
      const day = Number(month[1])
      if (day < 1 || day > 31) throw Error('每月重复的日期应在 1 到 31 之间。')
      for (let i = 0; i < 3; i++) {
        const d = new Date(base.getFullYear(), base.getMonth() + i, day)
        if (d.getDate() === day && dateKey(d) >= today) {
          due = dateKey(d)
          break
        }
      }
    } else if (repeat === 'weekdays')
      due = offsetDate([1, 0, 0, 0, 0, 0, 2][base.getDay()], base)
    else if (time || repeat === 'daily') due = today
  }
  const stamp = timeMatch?.[0]?.trim() || ''
  const clockToken =
    token.endsWith('晚') || token.endsWith('早') ? stamp.slice(1) : stamp
  const title = s
    .replace(token, '')
    .replace(clockToken, '')
    .replace(
      /^(之前|以前|前|每个工作日|工作日|每天|每日|请|提醒我|帮我|紧急|重要|优先|规划|安排|计划|\s)+/,
      '',
    )
    .trim()
  return { due, time, title: title || s }
}

export function localPlans(w: Workspace, input: string, today = dateKey()) {
  const rows = input
    .split(/[，,；;。\n]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const repeat: Plan['repeat'] = /工作日/.test(s)
        ? 'weekdays'
        : /每周|每星期/.test(s)
          ? 'weekly'
          : /每天|每日/.test(s)
            ? 'daily'
            : /每月/.test(s)
              ? 'monthly'
              : ''
      const { due, time, title } = parseWhen(
        normalizeWhen(s)
          .replace(/(\d)\s+(?=[月日号])/g, '$1')
          .replace(/(明年|今年|\d{4}年|\d月)\s+(?=\d)/g, '$1'),
        today,
        repeat,
      )
      const area =
        /学习|读书|课程|英语|考试|雅思|托福|复习|考证|刷题|单词/.test(s)
          ? 'study'
          : /生活|婚|打扫|卫生|房间|家里|家务|清洁|健身|运动|跑步|买菜|洗衣|旅行|搬家|休息|取快递/.test(
                s,
              )
            ? 'life'
            : 'work'
      const kind =
        repeat || time
          ? 'task'
          : /验收节点|里程碑|项目验收/.test(s)
            ? 'milestone'
            : due.length === 7 ||
                /目标|结婚|婚礼|考完|通过.{0,8}(?:考试|雅思|托福)|考取/.test(s)
              ? 'goal'
              : 'task'
      const priority = /紧急|重要|高优先|尽快/.test(s)
        ? 'high'
        : /低优先|有空|不急/.test(s)
          ? 'low'
          : 'medium'
      const itemType = /缺陷|bug/i.test(title)
        ? 'bug'
        : /整改/.test(title)
          ? 'fix'
          : /测试|回归/.test(title)
            ? 'test'
            : /投标|标书/.test(title)
              ? 'bid'
              : /需求/.test(title)
                ? 'requirement'
                : 'task'
      return { title, kind, due, area, priority, repeat, time, itemType }
    })
  const plans = preparePlans(w, rows)
  // A short follow-on clause may refer only to the immediately preceding
  // named project. Never invent an artifact or a pass condition.
  return plans.map((item, index) => {
    const previous = plans[index - 1]
    if (
      !item.repeat &&
      !item.time &&
      item.source === 'work' &&
      item.due &&
      /^(?:联调|节点|阶段)?(?:验收|复验|终验|初验)$/.test(item.title) &&
      previous &&
      active(w).some((p) => p.id === previous.source)
    ) {
      return {
        ...item,
        kind: 'milestone' as const,
        priority: 'high' as const,
        source: previous.source,
      }
    }
    return item
  })
}

// Single commands open an existing workflow. Mixed lists always go through preview.
export function commandDialog(input: string): Dialog | undefined {
  const prompt = input.trim()
  const s = prompt
    .replace(/^(请|帮我|给我|麻烦|一下|\s)+/, '')
    .replace(/[。！!]+$/, '')
  if (/[，,；;。\n]/.test(s)) return
  const plan = s.match(
    /^(?:拆解|规划|制定计划|安排计划|智能规划|做个计划|做一份计划)(?:一下|一个)?[：:\s]*(.+)$/s,
  )
  if (plan) return { kind: 'planner', prompt: plan[1] }
  const report = s.match(
    /^(?:写|一份|生成|起草|今天的?|本周的?|这周的?|工作|一下|个|\s)*(日报|周报)$/,
  )
  if (report)
    return { kind: 'report', type: report[1] === '周报' ? 'weekly' : 'daily' }
  if (/^(?:新建|创建|起草|新增)(?:一个|个)?(?:.*?项目)(?:$|[：:\s])/.test(s))
    return { kind: 'project', ai: true, prompt }
  if (
    /^(?:开始|启动|开启|计时|专注).*?(?:专注|时钟|计时|番茄钟)|^专注|开始.{0,12}分钟专注/.test(
      s,
    )
  )
    return { kind: 'focus', ai: true, prompt }
  if (
    /^(?:完成任务|标记完成|已完成|我已完成|我完成了)|(?:已完成|做完了|标记为完成)$/.test(
      s,
    )
  )
    return { kind: 'complete', prompt }
}
