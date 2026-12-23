import { SaxesParser } from 'saxes'
import {
  formatMoment,
  targets,
  type DigestArticle,
  type DigestPlan,
  type Feed,
  type FeedStatus,
} from '../../src/domain/learningDigest.ts'

export type Candidate = Omit<DigestArticle, 'summary' | 'reason'> & {
  description: string
  terms: string
}
type Result = {
  source: Feed
  items: Candidate[]
  mirror?: boolean
  problem?: FeedStatus['result']
}
type Row = Record<string, unknown>
export const cleanText = (s: unknown, n: number) =>
  typeof s === 'string'
    ? s
        .slice(0, 6000)
        .replace(/<[^<>]{1,512}>/g, ' ')
        .replace(/(?:https?|file|obsidian|javascript|data):[^\s，。；]+/gi, ' ')
        .replace(
          /[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g,
          ' ',
        )
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, n)
        .trim()
    : ''
const row = (x: unknown): Row =>
  x && typeof x === 'object' && !Array.isArray(x) ? (x as Row) : {}
const count = (x: unknown) =>
  typeof x === 'number' && Number.isFinite(x) && x >= 0 ? Math.floor(x) : 0
const number = (n: unknown) => count(n).toLocaleString('en-US')
const date = (s: unknown, zone: string) => {
  if (typeof s !== 'string' || s.length > 80 || !Number.isFinite(Date.parse(s)))
    return ''
  return formatMoment(s, zone).slice(0, 10)
}
const languages: Record<string, string> = {
  'text-generation': '文本生成',
  'image-text-to-text': '图文理解',
  'automatic-speech-recognition': '语音识别',
  'text-to-image': '文生图',
  'text-to-video': '文生视频',
  'image-to-video': '图生视频',
  'image-to-text': '图像描述',
  'text-to-speech': '语音合成',
  'audio-text-to-text': '语音理解',
  'feature-extraction': '向量表征',
  'text-to-audio': '音频生成',
  'image-to-image': '图像生成',
  'text-classification': '文本分类',
  'any-to-any': '多模态',
  'visual-question-answering': '视觉问答',
  'sentence-similarity': '语义相似度',
}
const categories: Record<string, string> = {
  'cs.AI': '人工智能',
  'cs.CL': '计算语言学',
  'cs.CV': '计算机视觉',
  'cs.LG': '机器学习',
  'cs.SD': '声音',
  'cs.RO': '机器人',
}
const keywords: Record<string, string[]> = {
  智能体: ['agent', 'tool use', 'tool calling', 'multi-agent', 'mcp'],
  大语言模型: [
    'llm',
    'language model',
    'text-generation',
    'transformer',
    'qwen',
    'deepseek',
  ],
  多模态: [
    'multimodal',
    'multi-modal',
    'vision-language',
    'image-text-to-text',
    'any-to-any',
    'vlm',
  ],
  代码生成: [
    'code generation',
    'code agent',
    'coding',
    'github copilot',
    'codex',
    'coder',
  ],
  本地部署: [
    'ollama',
    'llama.cpp',
    'gguf',
    'on-device',
    'local inference',
    'self-hosted',
  ],
  推理优化: [
    'inference',
    'quantiz',
    'kv cache',
    'speculative decoding',
    'vllm',
    'mlx',
  ],
  图像与视频: [
    'diffusion',
    'video',
    'image',
    'vision',
    'text-to-image',
    'cs.cv',
  ],
  语音: ['speech', 'text-to-audio', 'audio', 'voice', 'asr', 'tts', 'cs.sd'],
  机器人: ['robot', 'embodied', 'manipulation', 'cs.ro'],
  rag: [
    'retrieval',
    'knowledge base',
    'embedding',
    'vector database',
    'vector search',
  ],
}

const useful = (v: Candidate) =>
  !!v.title &&
  v.title.length <= 200 &&
  v.url.length <= 640 &&
  !!v.published &&
  targets[v.source].test(v.url) &&
  !v.url.includes('/../') &&
  !v.url.endsWith('/..') &&
  !v.url.endsWith('/.') &&
  !/(?:\b(?:crack(?:ed)?|keygen|malware|stealer|ransomware|password[- ]?dump)\b|破解补丁|博彩|刷星)/i.test(
    v.title + ' ' + v.description,
  )
const words = (v: unknown) =>
  Array.isArray(v)
    ? v
        .slice(0, 18)
        .map((t) => cleanText(t, 60))
        .filter(Boolean)
    : []
function jsonItems(
  source: 'github' | 'huggingface',
  data: string,
  zone: string,
) {
  const info: unknown = JSON.parse(data)
  const records = source === 'github' ? row(info).items : info
  if (!Array.isArray(records)) throw Error('No items')
  const items: Candidate[] = []
  for (const entry of records.slice(0, 100)) {
    const v = row(entry)
    if (
      v.private === true ||
      v.disabled === true ||
      v.archived === true ||
      v.fork === true
    )
      continue
    if (source === 'github') {
      const title = cleanText(v.full_name, 200),
        url = 'https://github.com/' + title,
        description = cleanText(v.description, 340),
        terms = words(v.topics).join(' '),
        lang = cleanText(v.language, 48),
        license = cleanText(row(v.license).spdx_id, 32)
      if (!description && !terms) continue
      items.push({
        source,
        title,
        url,
        published: date(v.created_at, zone),
        signal: [
          lang,
          '累计 ' + number(v.stargazers_count) + ' 星',
          license && license !== 'NOASSERTION' ? license : '',
        ]
          .filter(Boolean)
          .join(' · '),
        description: description || terms,
        terms: lang + ' ' + terms,
      })
    } else {
      const title = cleanText(v.id ?? v.modelId, 200),
        url = 'https://huggingface.co/' + title
      const tags = words(v.tags).filter(
        (t) => !/^(?:region:|base_model:|license:|arxiv:)/.test(t),
      )
      const kind = cleanText(v.pipeline_tag, 42)
      const label = Object.hasOwn(languages, kind)
        ? languages[kind]
        : kind || '模型'
      const trend =
        typeof v.trendingScore === 'number'
          ? '热度 ' + number(v.trendingScore)
          : '热门榜'
      const signal = [
        label,
        trend,
        '喜欢 ' + number(v.likes),
        ...(typeof v.downloads === 'number'
          ? ['下载 ' + number(v.downloads)]
          : []),
      ].join(' · ')
      const summary = tags.length
        ? '公开标签包含 ' + tags.slice(0, 5).join('、') + '。'
        : '当前收录于 Hugging Face 热门模型榜。'
      items.push({
        source,
        title,
        url,
        published: date(v.createdAt, zone),
        signal,
        description: cleanText(summary, 340),
        terms: kind + ' ' + tags.join(' '),
      })
    }
  }
  const valid = items.filter(useful)
  if (records.length && !valid.length) throw Error('Unsupported records')
  return valid
}

function xmlItems(
  source: 'arxiv' | 'openai' | 'deepmind',
  data: string,
  zone: string,
) {
  const records: Candidate[] = []
  const atom = source === 'arxiv',
    target = atom ? 'entry' : 'item'
  let root = '',
    depth = 0,
    start = 0,
    object: Record<string, string> = {},
    field = '',
    observed = 0
  const parser = new SaxesParser()
  parser.on('doctype', () => {
    throw Error('DTD disabled')
  })
  parser.on('opentag', (tag) => {
    if (++depth > 36) throw Error('Too deep')
    const name = tag.name.toLowerCase()
    if (depth === 1) root = name
    if (!start && name === target) {
      start = depth
      object = {}
      observed++
    } else if (start && depth === start + 1) {
      if (
        [
          'title',
          'summary',
          'description',
          'link',
          'id',
          'pubdate',
          'published',
          'category',
        ].includes(name)
      )
        field = name
      if (name === 'arxiv:primary_category')
        object.primary = tag.attributes.term
    }
  })
  const collect = (t: string) => {
    if (field && start && (object[field]?.length || 0) < 5000)
      object[field] = (object[field] || '') + t.slice(0, 5000)
  }
  parser.on('text', collect)
  parser.on('cdata', collect)
  parser.on('closetag', () => {
    if (start && depth === start + 1) field = ''
    if (depth === start && start) {
      start = 0
      if (records.length < 180) {
        const title = cleanText(object.title, 200)
        let url = (atom ? object.id : object.link)?.trim() || ''
        if (atom)
          url = url.replace(/^http:\/\/arxiv\.org\//, 'https://arxiv.org/')
        const published = date(atom ? object.published : object.pubdate, zone)
        const description = cleanText(
          atom ? object.summary : object.description,
          560,
        )
        const terms = cleanText(object.primary || object.category, 64)
        const signal = atom
          ? '预印本' +
            (terms
              ? ' · ' +
                (Object.hasOwn(categories, terms) ? categories[terms] : terms)
              : '')
          : '官方发布' + (terms ? ' · ' + terms : '')
        const record = {
          source,
          title,
          url,
          published,
          description: description || title,
          signal,
          terms,
        }
        if (useful(record)) records.push(record)
      }
    }
    depth--
  })
  parser.write(data).close()
  if (root !== (atom ? 'feed' : 'rss') || (observed > 0 && !records.length))
    throw Error('Invalid feed')
  return records
}
export function parseFeed(
  source: Feed,
  data: string,
  zone: string,
): Candidate[] {
  return source === 'huggingface' || source === 'github'
    ? jsonItems(source, data, zone)
    : xmlItems(source, data, zone)
}
export const dayBefore = (day: string, delta: number) =>
  new Date(Date.parse(day + 'T00:00:00Z') - delta * 86400000)
    .toISOString()
    .slice(0, 10)
export function chooseItems(
  result: Result,
  plan: DigestPlan,
  day: string,
  seen: Set<string>,
) {
  const { source, mirror, problem } = result
  const cutoff = dayBefore(day, plan.window - 1)
  const pool = result.items.filter(
    (v) => v.published >= cutoff && v.published <= day,
  )
  // Revisions of an arXiv paper share a work identifier.
  const canonical = (url: string) =>
    url.startsWith('https://arxiv.org/abs/') ? url.replace(/v\d+$/, '') : url
  const unique = new Set([...seen].map(canonical))
  const ranked = pool
    .map((v, rank) => {
      const fields = (
        v.title +
        ' ' +
        v.terms +
        ' ' +
        v.description +
        ' ' +
        v.signal
      ).toLowerCase()
      const score = plan.topics.reduce((n, t) => {
        const key = t.toLowerCase()
        return (
          n +
          ([key, ...(Object.hasOwn(keywords, key) ? keywords[key] : [])].some(
            (word) => fields.includes(word),
          )
            ? 1
            : 0)
        )
      }, 0)
      const group =
        source === 'arxiv'
          ? v.terms
          : source === 'huggingface'
            ? v.signal.split(' · ')[0]
            : ''
      return { v, rank, score, group }
    })
    .filter(({ v }) => !unique.has(canonical(v.url)))
  // Topic matches come first. Within a few nearby results, prefer another
  // modality or field over several consecutive papers on the same subject.
  const items: Candidate[] = []
  const groups = new Set<string>()
  const priority = (r: (typeof ranked)[number]) =>
    r.rank + (r.group && groups.has(r.group) ? 5 : 0)
  while (ranked.length && items.length < plan.perFeed) {
    ranked.sort(
      (a, b) =>
        b.score - a.score || priority(a) - priority(b) || a.rank - b.rank,
    )
    const { v, group } = ranked.shift()!
    const key = canonical(v.url)
    if (unique.has(key)) continue
    unique.add(key)
    groups.add(group)
    items.push(v)
  }
  const check: FeedStatus = {
    source,
    count: items.length,
    found: pool.length,
    ...(mirror ? { mirror: true } : {}),
    result: problem || (items.length ? 'ok' : pool.length ? 'seen' : 'empty'),
  }
  return { items, check }
}

function endpoint(source: Feed, cutoff: string, mirror: boolean) {
  switch (source) {
    case 'huggingface':
      return (
        (mirror ? 'https://hf-mirror.com' : 'https://huggingface.co') +
        '/api/models?sort=trendingScore&direction=-1&limit=50'
      )
    case 'github':
      return (
        'https://api.github.com/search/repositories?q=created:%3E%3D' +
        cutoff +
        '+stars:%3E5+archived:false+fork:false&sort=stars&order=desc&per_page=40'
      )
    case 'arxiv':
      return 'https://export.arxiv.org/api/query?search_query=cat%3Acs.AI+OR+cat%3Acs.CL+OR+cat%3Acs.CV+OR+cat%3Acs.LG+OR+cat%3Acs.SD+OR+cat%3Acs.RO&sortBy=submittedDate&sortOrder=descending&max_results=45'
    case 'openai':
      return 'https://openai.com/news/rss.xml'
    case 'deepmind':
      return 'https://deepmind.google/blog/rss.xml'
  }
}
async function readLimited(res: Response) {
  const cap = 3 * 1024 * 1024
  const reader = res.body?.getReader()
  if (!reader) throw Error('Empty response')
  let text = '',
    bytes = 0
  const decoder = new TextDecoder('utf-8', { fatal: true })
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      if ((bytes += value.byteLength) > cap) throw Error('Too large')
      text += decoder.decode(value, { stream: true })
    }
    return text + decoder.decode()
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}
// The cache holds public metadata only. Neither topic preferences nor API keys
// are sent to any feed. One in-flight request per endpoint, no arbitrary URLs.
export function digestFeeds(
  zone: string,
  send: typeof fetch = fetch,
  now = Date.now,
) {
  const cache = new Map<string, { until: number; data: Promise<Result> }>()
  async function retrieve(
    source: Feed,
    url: string,
    mirror: boolean,
    signal: AbortSignal,
  ): Promise<Result> {
    const limit = AbortSignal.timeout(
      source === 'huggingface' && !mirror ? 8500 : 23000,
    )
    const stop = AbortSignal.any([limit, signal])
    let parsed = false
    try {
      const response = await send(url, {
        redirect: 'error',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        signal: stop,
        headers: {
          'User-Agent':
            'Tickroom-Studio/0.15 (+https://github.com/Liuxuexijpg/tickroom-studio)',
          ...(source === 'github'
            ? { Accept: 'application/vnd.github+json' }
            : {}),
        },
      })
      if (!response.ok) {
        await response.body?.cancel().catch(() => {})
        return {
          source,
          items: [],
          problem:
            response.status === 429 || response.status === 403
              ? 'limited'
              : 'unavailable',
        }
      }
      parsed = true
      const items = parseFeed(source, await readLimited(response), zone)
      return { source, items, mirror }
    } catch {
      return {
        source,
        items: [],
        problem: stop.aborted ? 'timeout' : parsed ? 'invalid' : 'unavailable',
      }
    }
  }
  async function load(
    source: Feed,
    cutoff: string,
    mirror: boolean,
    signal: AbortSignal,
  ) {
    const url = endpoint(source, cutoff, mirror)
    const existing = cache.get(url)
    if (existing && existing.until > now()) return existing.data
    for (const [k, v] of cache) if (v.until <= now()) cache.delete(k)
    const cached = {
      until: now() + 30 * 60_000,
      data: retrieve(source, url, mirror, signal),
    }
    cache.set(url, cached)
    const result = await cached.data
    if (result.problem) cached.until = now() + 60_000
    return result
  }
  return async (
    plan: DigestPlan,
    day: string,
    seen: Set<string>,
    signal: AbortSignal,
  ) => {
    const cutoff = dayBefore(day, plan.window - 1)
    const list = await Promise.all(
      plan.sources.map(async (source) => {
        let result = await load(source, cutoff, false, signal)
        if (
          source === 'huggingface' &&
          plan.mirror &&
          result.problem &&
          !signal.aborted
        )
          result = await load(source, cutoff, true, signal)
        return chooseItems(result, plan, day, seen)
      }),
    )
    return {
      checks: list.map((r) => r.check),
      items: list.flatMap((r) => r.items),
    }
  }
}
