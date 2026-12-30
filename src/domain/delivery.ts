import type { Milestone, Project, ReviewRound, Task } from './model.ts'
import { dateKey, dayGap } from './dates.ts'

export function receipt(p: Project) {
  const last = p.receipts?.at(-1)
  return last?.kind === 'received' ? last : undefined
}
export function commitment(p: Project) {
  return p.dueChanges?.find((change) => change.from)?.from || p.due
}
export function difference(actual: string, due: string) {
  if (!due || !actual) return ''
  const gap = dayGap(actual, due)
  return gap === 0
    ? '如期'
    : (gap < 0 ? '提前 ' : '晚 ') + Math.abs(gap) + ' 天'
}
export function receiptDetail(p: Project) {
  const signed = receipt(p)
  if (!signed) return ''
  const planned = commitment(p)
  return (
    signed.day +
    ' 已签收 · 较' +
    (planned === p.due ? '计划' : '原定') +
    difference(signed.day, planned) +
    (planned === p.due ? '' : ' · 较现计划' + difference(signed.day, p.due))
  )
}
export function sign(
  p: Project,
  entry: Pick<
    NonNullable<Project['receipts']>[number],
    'kind' | 'by' | 'day' | 'evidence'
  >,
  today = dateKey(),
): Project {
  if (!p.due || !p.delivery || p.archived)
    throw Error('请先设置项目交付物和计划日期')
  const previous = receipt(p)
  if (!!previous !== (entry.kind === 'revoked'))
    throw Error('签收状态已改变，请刷新后重试')
  if (!entry.by.trim() || !entry.evidence.trim())
    throw Error('请填写经办人及凭据或撤销原因')
  if (
    !entry.day ||
    entry.day > today ||
    entry.day < (p.receipts?.at(-1)?.day || p.start)
  )
    throw Error('请核对实际日期和上一条记录')
  return {
    ...p,
    receipts: [
      ...(p.receipts || []),
      {
        ...entry,
        by: entry.by.trim(),
        evidence: entry.evidence.trim(),
        due: p.due,
        delivery: p.delivery,
      },
    ],
  }
}
export function reschedule(
  p: Project,
  due: string,
  reason: string,
  today = dateKey(),
) {
  if (p.due === due || (!p.due && !p.dueChanges?.length)) return p.dueChanges
  if (receipt(p)) throw Error('请先撤销原签收再调整交付日期')
  if (!reason.trim()) throw Error('请说明交付计划调整原因')
  return [
    ...(p.dueChanges || []),
    { from: p.due, to: due, reason: reason.trim(), day: today },
  ]
}
export function nodeDate(m: Milestone) {
  return m.result === 'conditional' && m.followUp ? m.followUp : m.due
}
export function needsReview(m: Milestone | undefined, linked: number) {
  if (linked) return true
  if (!m) return false
  return (
    m.formal ??
    Boolean(
      m.criteria ||
      m.record ||
      m.result === 'revision' ||
      m.result === 'conditional',
    )
  )
}
function snapshot(m: Milestone): ReviewRound {
  const { result, criteria, record, reviewer, followUp, exception } = m
  return { result, criteria, record, reviewer, followUp, exception }
}
export function changedDecision(a: Milestone | undefined, b: Milestone) {
  return (
    !a ||
    JSON.stringify(snapshot(a)) !== JSON.stringify(snapshot(b)) ||
    a.title !== b.title ||
    a.deliverable !== b.deliverable
  )
}
export function reviewProblem(
  prev: Milestone | undefined,
  node: Milestone,
  links: Task[],
  today = dateKey(),
) {
  if (!changedDecision(prev, node) && prev?.formal === node.formal) return ''
  if (
    node.formal === false &&
    (needsReview(prev, links.length) || node.result === 'conditional')
  )
    return '正式验收或已关联事项的节点不能降为普通提醒'
  if (node.result === 'pending') return ''
  if (
    node.formal ||
    needsReview(prev, links.length) ||
    needsReview(node, links.length) ||
    node.result === 'conditional'
  ) {
    if (!node.record.trim() || !node.reviewer?.trim())
      return '请填写本轮验收记录和确认人'
    if (node.result !== 'revision' && !node.criteria.trim())
      return '请填写可核对的通过条件'
    if (node.result === 'accepted' && links.some((t) => !t.done))
      return '还有必过事项未完成，可先登记整改或有条件通过'
    if (
      node.result === 'conditional' &&
      (!node.exception?.trim() || !node.followUp || node.followUp < today)
    )
      return '请写明放行原因、补办内容并选择复查日期'
  }
  return ''
}
export function review(
  prev: Milestone | undefined,
  candidate: Milestone,
  links: Task[],
  day = dateKey(),
): Milestone {
  const node = {
    ...candidate,
    rounds: prev?.rounds,
    versions: prev?.versions,
    exception:
      candidate.result === 'conditional' ? candidate.exception : undefined,
    followUp:
      candidate.result === 'conditional' ? candidate.followUp : undefined,
  }
  const problem = reviewProblem(prev, node, links, day)
  if (problem) throw Error(problem)
  if (!changedDecision(prev, node) && prev?.formal === node.formal) return node
  if (node.result === 'pending' && (!prev || prev.result === 'pending'))
    return node
  const rounds = [...(prev?.rounds || [])]
  if (prev && !rounds.length && (prev.result !== 'pending' || prev.record))
    rounds.push(snapshot(prev))
  rounds.push({
    ...snapshot(node),
    day,
    openItems: links.filter((t) => !t.done).map((t) => t.title),
  })
  return { ...node, rounds }
}
