import { z } from 'zod'

export const issueStatuses = {
  open: '待处理',
  planned: '已排期',
  active: '处理中',
  verify: '待验收',
  closed: '已关闭',
  reopened: '已重开',
}
export const feedbackTypes = {
  problem: '使用问题',
  idea: '新需求',
  improve: '体验改进',
}
export const impactLabels = { high: '高', medium: '中', low: '低' }
const status = z.enum([
  'open',
  'planned',
  'active',
  'verify',
  'closed',
  'reopened',
])
const fields = {
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().max(10000),
  area: z.string().trim().min(1).max(60),
  type: z.enum(['problem', 'idea', 'improve']),
  priority: z.enum(['high', 'medium', 'low']),
}
const event = z.object({
  at: z.iso.datetime(),
  status,
  text: z.string().trim().max(3000),
  version: z.string().trim().max(36),
})
const record = z.object({
  number: z.int().positive(),
  ...fields,
  history: z.array(event).min(1),
})
const revision = z.int().nonnegative()
export const issueBook = z
  .object({ revision, items: z.array(record) })
  .refine(
    (b) =>
      b.items.every((it, n) => it.number === n + 1) &&
      b.items.reduce((n, i) => n + i.history.length, 0) === b.revision,
  )
export const feedbackChange = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('create'), revision, ...fields }),
  z.strictObject({
    kind: z.literal('edit'),
    revision,
    number: z.int().positive(),
    ...fields,
  }),
  z.strictObject({
    kind: z.literal('comment'),
    revision,
    number: z.int().positive(),
    status,
    text: z.string().trim().max(3000),
  }),
])
export type IssueBook = z.infer<typeof issueBook>
export type Issue = IssueBook['items'][number]
export type FeedbackChange = z.infer<typeof feedbackChange>
export type IssueStatus = keyof typeof issueStatuses
export const emptyBook = (): IssueBook => ({ revision: 0, items: [] })
export const latest = (i: Issue) => i.history[i.history.length - 1]
export function recordChange(
  book: IssueBook,
  input: unknown,
  version: string,
  at = new Date().toISOString(),
): IssueBook {
  const change = feedbackChange.parse(input)
  if (change.revision !== book.revision)
    throw Error('反馈已在别处更新，请刷新后重试。')
  const items = book.items.slice()
  if (change.kind === 'create') {
    const { kind, revision, ...fields } = change
    items.push({
      number: items.length + 1,
      ...fields,
      history: [{ at, status: 'open', text: '', version }],
    })
  } else {
    const item = items[change.number - 1]
    if (!item) throw Error('找不到对应反馈。')
    const prev = latest(item).status
    if (change.kind === 'edit') {
      const { kind, revision, number, ...values } = change
      const names = {
        title: '标题',
        description: '补充背景',
        area: '所属模块',
        type: '反馈类型',
        priority: '优先级',
      }
      const changed = (Object.keys(names) as (keyof typeof names)[]).filter(
        (k) => item[k] !== values[k],
      )
      if (!changed.length) throw Error('反馈内容没有变化。')
      items[number - 1] = {
        ...item,
        ...values,
        history: [
          ...item.history,
          {
            at,
            status: prev,
            text: '已编辑' + changed.map((k) => names[k]).join('、'),
            version,
          },
        ],
      }
    } else {
      if (prev === change.status && !change.text)
        throw Error('请补充说明或变更状态。')
      if (
        (prev === 'closed' &&
          !['closed', 'reopened'].includes(change.status)) ||
        (prev !== 'closed' &&
          prev !== 'reopened' &&
          change.status === 'reopened')
      )
        throw Error('请先检查当前状态。')
      items[change.number - 1] = {
        ...item,
        history: [
          ...item.history,
          { at, status: change.status, text: change.text, version },
        ],
      }
    }
  }
  const next = issueBook.parse({ items, revision: book.revision + 1 })
  if (new TextEncoder().encode(JSON.stringify(next)).length > 2 * 1024 * 1024)
    throw Error('反馈存储已满，请先导出记录。')
  return next
}
export function issueMarkdown(i: Issue) {
  const quote = (s: string) =>
    s
      .split('\n')
      .map((l) => '    ' + l)
      .join('\n')
  return [
    '## #' + i.number + '　' + i.title.replace(/[\r\n]/g, ' '),
    [
      issueStatuses[latest(i).status],
      feedbackTypes[i.type],
      impactLabels[i.priority] + '优先级',
      i.area,
    ].join(' · '),
    quote(i.description),
    ...i.history.map(
      (h) =>
        h.at +
        ' · ' +
        issueStatuses[h.status] +
        ' · ' +
        h.version +
        '\n\n' +
        quote(h.text),
    ),
  ].join('\n\n')
}
