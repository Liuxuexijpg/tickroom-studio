import type { Workspace } from './model.ts'
import { dateKey } from './dates.ts'
import type { Proposal, WorkClip } from './workCapture.ts'
import { localProposal, redactWork } from './workCapture.ts'
import { workReceipts } from './workJournal.ts'

// Focus sessions are already stored with the workspace. No OS tracking needed.
// A fixed, non-secret reference keeps a confirmed or deleted session from resurfacing.
export function looseSessions(w: Workspace, day: string) {
  const known = workReceipts(w, day)
  const projects = new Map(
    w.projects.filter((p) => !p.archived).map((p) => [p.id, p.name]),
  )
  const result = [] as {
    source: string
    project: string
    ref: string
    minutes: number
    time: string
  }[]
  for (const s of w.sessions) {
    if (
      s.taskId ||
      s.end - s.start < 300000 ||
      dateKey(new Date(s.end)) !== day
    )
      continue
    if (s.source !== 'work' && !projects.has(s.source)) continue
    const ref = 'f0c05e55' + Math.floor(s.start).toString(16).padStart(24, '0')
    if (known.has(ref)) continue
    const start = new Date(s.start)
    result.push({
      source: s.source,
      project: projects.get(s.source) || '工作杂活',
      ref,
      minutes: Math.floor((s.end - s.start) / 60000),
      time: start.toLocaleTimeString('zh-CN', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }),
    })
  }
  return result.reverse()
}

const completed =
  /(已(?:经)?(?:完成|实现|修复|解决|发布|交付|合并|提交|部署|更新|通过|补齐|上线|添加|整理|验证)|(?:回归|验收|测试|检查)通过|\b(?:implemented|completed|deployed|fixed|merged|shipped)\b)/i
const uncertain =
  /(未|没有|待确认|将要|失败|暂时|无法|还需|不能|尚需|未能|计划|如果|建议|预期|\b(?:not|failed|if|pending|would|will|should)\b)/i
const compact = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{P}\p{Z}\s]+/gu, '')
export function missedWork(
  clips: WorkClip[],
  known: ReadonlyMap<string, unknown>,
) {
  const groups = new Map<string, Proposal>()
  const used = new Set<string>()
  for (const c of clips) {
    if (known.has(c.ref) || used.has(c.ref) || !c.reply.trim()) continue
    const request = redactWork(c.request),
      reply = redactWork(c.reply)
    const key = compact(request)
    if (
      key.length < 4 ||
      key.length > 500 ||
      !reply ||
      /^(?:好的|继续|收到|谢谢|ok|嗯嗯|确认|明白|可以|知道了)+$/.test(key)
    )
      continue
    const proposal = localProposal({ ...c, request, reply })
    const previous = groups.get(key)
    if (previous && previous.refs.length >= 100) continue
    if (!previous && groups.size >= 100) continue
    if (previous) proposal.refs = [...previous.refs, c.ref]
    if (completed.test(reply) && !uncertain.test(reply)) proposal.mark = 'done'
    groups.set(key, proposal)
    used.add(c.ref)
  }
  return [...groups.values()]
}
