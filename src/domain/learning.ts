import {
  insightKinds,
  type Experience,
  type Insight,
  type Workspace,
} from './model.ts'
import { dateKey } from './dates.ts'
import { same } from './cloud.ts'
import { readObject } from '../features/ai/drafts.ts'

export function insightTitle(i: Insight) {
  const title = (i.polished?.trim() || i.text.trim()).split('\n')[0]
  const chars = Array.from(title)
  return chars.slice(0, 66).join('') + (chars.length > 66 ? '…' : '')
}
export function dueInsights(w: Workspace, today = dateKey()) {
  return (w.insights || [])
    .filter((i) => i.reviewOn && i.reviewOn <= today)
    .sort(
      (a, b) =>
        a.reviewOn!.localeCompare(b.reviewOn!) ||
        a.created.localeCompare(b.created),
    )
}
export function insightMatch(i: Insight, w: Workspace, query: string) {
  const q = query.trim().toLowerCase()
  return (
    !q ||
    [
      i.text,
      i.obsidian?.target,
      i.polished,
      i.reflection,
      insightKinds[i.kind],
      i.friend?.name,
      i.friend?.impact,
      i.background,
      i.source,
      i.tags,
      i.note,
      i.principle,
      i.question,
      i.action,
      w.projects.find((p) => p.id === i.projectId)?.name,
      w.tasks.find((t) => t.id === i.taskId)?.title,
      ...i.reviews.map((r) => r.reflection),
    ].some((v) => v?.toLowerCase().includes(q))
  )
}
export function putInsight(w: Workspace, next: Insight, original?: Insight) {
  const rows = w.insights || []
  const current = rows.find((i) => i.id === next.id)
  if (!next.text.trim() || !same(current, original)) return w
  if (next.projectId && !w.projects.some((p) => p.id === next.projectId))
    return w
  if (
    next.taskId &&
    !w.tasks.some(
      (t) =>
        t.id === next.taskId &&
        (!next.projectId || t.source === next.projectId),
    )
  )
    return w
  return {
    ...w,
    insights: current
      ? rows.map((i) => (i === current ? next : i))
      : [...rows, next],
  }
}
export function reviewInsight(
  i: Insight,
  reflection: string,
  next?: string,
  today = dateKey(),
): Insight {
  if (!reflection.trim()) throw Error('先写下一句自己的理解。')
  if (next && next <= today) throw Error('下次复习请选今天之后的日期。')
  return {
    ...i,
    reviewOn: next,
    reviews: [
      ...i.reviews,
      { day: today, reflection: reflection.trim(), next },
    ],
  }
}
// Keep private links, amounts, screenshots and history out of all model requests.
export const insightContext = (i: Insight) => ({
  原文: i.text,
  背景: i.background,
  已有理解: i.principle,
})
export function polishDraft(input: string) {
  const content = input.trim()
  if (!content || content.length > 6000)
    throw Error('请让模型返回 6000 字以内的正文。')
  return content
}
export function insightDraft(input: string) {
  const data = readObject(input)
  function field(key: string, n: number) {
    const v = data[key]
    if (typeof v !== 'string' || !v.trim() || v.length > n)
      throw Error('请让模型返回简短的要点、问题与行动。')
    return v.trim()
  }
  return {
    principle: field('principle', 2500),
    question: field('question', 500),
    action: field('action', 500),
  }
}

export function resumeText(e: Experience) {
  const {
    alias,
    domain,
    level,
    role,
    scale,
    scope,
    challenge,
    action,
    outcome,
    stack,
  } = e
  const headline = [alias || '某项目', domain, level, role]
    .filter(Boolean)
    .join(' · ')
  return [
    headline,
    scale && '规模与对象　' + scale,
    scope && '职责范围　' + scope,
    challenge && '目标与难点　' + challenge,
    action && '关键行动　' + action,
    outcome && '实际成果　' + outcome,
    stack && '技术与方法　' + stack,
  ]
    .filter(Boolean)
    .join('\n')
}
export function profileHints(e: Experience) {
  return [
    [e.role, '补充你在项目中的实际角色'],
    [e.scope || e.action, '写明你独立负责了哪一部分'],
    [e.outcome, '用前后对比或真实交付说明结果'],
    [e.evidence, '私下留存结果出处，便于面试时核对'],
  ].flatMap(([value, hint]) => (value ? [] : [hint!]))
}
