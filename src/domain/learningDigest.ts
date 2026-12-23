import { z } from 'zod'

export const feeds = {
  huggingface: {
    label: 'Hugging Face',
    section: '热门模型',
    detail: '趋势榜 · 近期创建的热门模型',
  },
  github: {
    label: 'GitHub',
    section: '新项目',
    detail: '近期创建的公开仓库 · 按累计星标筛选',
  },
  arxiv: {
    label: 'arXiv',
    section: '研究进展',
    detail: '语言、视觉、机器学习与语音 · 预印本',
  },
  openai: {
    label: 'OpenAI',
    section: 'OpenAI 动态',
    detail: '官方新闻与模型发布',
  },
  deepmind: {
    label: 'Google DeepMind',
    section: 'DeepMind 动态',
    detail: '官方研究与产品进展',
  },
} as const
export type Feed = keyof typeof feeds
export const feedIds = Object.keys(feeds) as Feed[]
export const digestFolder = '刻间/学习日报'
export const dayNames = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']
export const allDays = [1, 2, 3, 4, 5, 6, 7]
export const topicOptions = [
  '智能体',
  '大语言模型',
  '多模态',
  '代码生成',
  '本地部署',
  '推理优化',
  '图像与视频',
  '语音',
  '机器人',
  'RAG',
]
export const maxPlans = 8
const feedKey = z.enum(['huggingface', 'github', 'arxiv', 'openai', 'deepmind'])
const short = (n: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(n)
    .refine((x) => !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(x))
const distinct = (values: unknown[]) => new Set(values).size === values.length
export const planInput = z.strictObject({
  name: z
    .string()
    .trim()
    .min(1)
    .max(36)
    .regex(/^[\p{L}\p{N}（）() ·_+-]+$/u),
  enabled: z.boolean(),
  time: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
  days: z.array(z.int().min(1).max(7)).min(1).max(7).refine(distinct),
  sources: z.array(feedKey).min(1).max(feedIds.length).refine(distinct),
  topics: z.array(short(32)).max(10).refine(distinct),
  perFeed: z.int().min(1).max(4),
  window: z.union([z.literal(7), z.literal(14), z.literal(30)]),
  mirror: z.boolean(),
  summarize: z.boolean(),
  archive: z.boolean(),
})
export const selectionInput = planInput
  .pick({
    sources: true,
    perFeed: true,
    window: true,
    topics: true,
    mirror: true,
  })
  .extend({ id: z.uuid().optional() })
export type DigestSelection = z.infer<typeof selectionInput>
export type DigestPlan = z.infer<typeof planInput>
export type PlanView = {
  id: string
  revision: string
  config: DigestPlan
  next?: string
}
export function defaultDigest(): DigestPlan {
  return {
    name: 'AI 技术早报',
    enabled: false,
    time: '08:00',
    days: [...allDays],
    sources: [...feedIds],
    topics: [],
    perFeed: 2,
    window: 14,
    mirror: false,
    summarize: true,
    archive: true,
  }
}
export const runStates = {
  queued: '等待生成',
  collecting: '收集资料',
  writing: 'DeepSeek 归纳中',
  complete: '已生成',
  empty: '暂无新内容',
  failed: '生成失败',
}
export type RunState = keyof typeof runStates
export const activeRun = (state: RunState) =>
  state === 'queued' || state === 'collecting' || state === 'writing'
export const reportModes = {
  ai: 'DeepSeek 归纳',
  plain: '公开资料摘录',
  fallback: '原文摘录',
}
export const problems = {
  no_model: '个人云未保存可用的 DeepSeek 连接',
  model_limit: 'DeepSeek 暂时限流',
  model_payment: 'DeepSeek 余额不足',
  model_key: 'DeepSeek 密钥不可用',
  model_reply: '模型回复不完整或来源编号有误',
  model_network: 'DeepSeek 连接失败或超时',
  feeds: '没有取得可用的新资料，请检查来源后重试',
  interrupted: '服务在生成时中断，未自动再次调用模型',
  failed: '本期未生成，请稍后重试',
  expired: '已跨天，请生成今天的日报',
} as const
export type DigestProblem = keyof typeof problems
export const feedResults = {
  ok: '已收录',
  empty: '时间范围内暂无内容',
  seen: '近期已收录',
  unavailable: '来源暂不可用',
  limited: '来源限流',
  invalid: '格式已变化',
  timeout: '访问超时',
}
const feedStatus = z.strictObject({
  source: feedKey,
  result: z.enum([
    'ok',
    'empty',
    'seen',
    'unavailable',
    'limited',
    'invalid',
    'timeout',
  ]),
  found: z.int().nonnegative(),
  count: z.int().nonnegative(),
  mirror: z.boolean().optional(),
})
export type FeedStatus = z.infer<typeof feedStatus>
export function sourceIssue(item: FeedStatus) {
  return !['ok', 'empty', 'seen'].includes(item.result)
}
export const targets: Record<Feed, RegExp> = {
  huggingface:
    /^https:\/\/huggingface\.co\/[a-zA-Z0-9][a-zA-Z0-9._-]*(?:\/[a-zA-Z0-9][a-zA-Z0-9._-]*)?$/,
  github: /^https:\/\/github\.com\/[a-zA-Z0-9][a-zA-Z0-9-]*\/[a-zA-Z0-9_.-]+$/,
  arxiv: /^https:\/\/arxiv\.org\/abs\/\d{4}\.\d{4,5}(?:v\d+)?$/,
  openai: /^https:\/\/openai\.com\/[a-zA-Z0-9_./%~-]+$/,
  deepmind: /^https:\/\/deepmind\.google\/[a-zA-Z0-9_./%~-]+$/,
}
const article = z
  .strictObject({
    source: feedKey,
    title: short(200),
    url: short(640),
    published: z.iso.date(),
    signal: short(176),
    summary: short(360),
    reason: short(220).optional(),
  })
  .refine(
    (x) =>
      targets[x.source].test(x.url) &&
      !x.url.includes('/../') &&
      !x.url.endsWith('/..') &&
      !x.url.endsWith('/.'),
  )
export type DigestArticle = z.infer<typeof article>
export type SelectionPreview = {
  day: string
  checks: FeedStatus[]
  items: Pick<
    DigestArticle,
    'source' | 'title' | 'published' | 'signal' | 'url'
  >[]
}
export const digestReport = z
  .strictObject({
    id: z.uuid(),
    day: z.iso.date(),
    name: planInput.shape.name,
    generated: z.iso.datetime(),
    zone: short(80),
    mode: z.enum(['ai', 'plain', 'fallback']),
    lead: short(400),
    practice: z
      .strictObject({ text: short(260), index: z.int().min(1).max(20) })
      .optional(),
    articles: z.array(article).min(1).max(20),
    checks: z.array(feedStatus).min(1).max(feedIds.length),
  })
  .refine((x) => !x.practice || x.practice.index <= x.articles.length)
export type DigestReport = z.infer<typeof digestReport>
export type DigestRun = {
  id: string
  planId: string
  day: string
  name: string
  state: RunState
  manual: boolean
  count: number
  checks: FeedStatus[]
  mode?: DigestReport['mode']
  error?: DigestProblem
  archive: 'off' | 'pending' | 'written' | 'conflict' | 'unavailable'
  file?: string
  started: string
  finished?: string
}
export type DigestList = {
  plans: PlanView[]
  runs: DigestRun[]
  today: string
  zone: string
  model?: string
  canArchive: boolean
  more: boolean
}
export type RunDetail = DigestRun & { report?: DigestReport }
export const digestDetailPath = (r: DigestReport) =>
  digestFolder + '/' + r.day + ' · ' + r.name + '.md'
export const labelDays = (values: number[]) => {
  const text = [...values]
    .sort((a, b) => a - b)
    .map((v) => dayNames[v - 1])
    .join('、')
  return values.length === 7
    ? '每天'
    : text === '周一、周二、周三、周四、周五'
      ? '周一至周五'
      : text
}
export function feedName(row: FeedStatus) {
  return feeds[row.source].label + (row.mirror ? '（经 hf-mirror.com）' : '')
}
export function formatMoment(when: string, zone: string) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(when))
}
// All outbound URLs come from fixed public feeds. Never paste raw Markdown,
// templates, embeds or HTML from third-party metadata into an Obsidian vault.
function literal(s: string) {
  return s
    .replace(/[\\\u0060*_{}[\]<>~|!$#^=]/g, '\\$&')
    .replace(/(https?|file|obsidian|javascript):/gi, '$1：')
}
export function digestMarkdown(report: DigestReport) {
  const r = digestReport.parse(report)
  const lines = [
    '# ' + r.day + ' · ' + literal(r.name),
    '',
    '> ' +
      reportModes[r.mode] +
      ' · ' +
      formatMoment(r.generated, r.zone) +
      ' (' +
      literal(r.zone) +
      ') · ' +
      r.articles.length +
      ' 条',
    '',
    '## 今日速读',
    '',
    literal(r.lead),
    '',
  ]
  const prior = new Set<Feed>()
  for (const [i, item] of r.articles.entries()) {
    if (!prior.has(item.source)) {
      lines.push('## ' + feeds[item.source].section, '')
      prior.add(item.source)
    }
    lines.push(
      '### ' + (i + 1) + '. [' + literal(item.title) + '](' + item.url + ')',
      '',
      item.published + ' · ' + literal(item.signal),
      '',
      literal(item.summary),
      '',
    )
    if (item.reason) lines.push('**为什么值得看**　' + literal(item.reason), '')
  }
  if (r.practice) {
    const item = r.articles[r.practice.index - 1]
    lines.push(
      '## 今天动手试试',
      '',
      literal(r.practice.text) +
        '  [查看第 ' +
        r.practice.index +
        ' 条原文](' +
        item.url +
        ')',
      '',
    )
  }
  lines.push('## 资料来源', '')
  for (const check of r.checks)
    lines.push(
      '- ' +
        feedName(check) +
        ' · ' +
        (check.count ? check.count + ' 条' : feedResults[check.result]),
    )
  if (r.checks.some((c) => c.source === 'arxiv'))
    lines.push('', 'arXiv 为预印本，研究结论有待验证。')
  lines.push('', '## 我的思考', '', '')
  return lines.join('\n')
}
