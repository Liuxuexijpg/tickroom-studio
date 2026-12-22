import { z } from 'zod'
import { insightKinds, type Insight } from './model.ts'

export const insightFolder = '刻间/随手记'
export const validPart = (name: string) =>
  name.length > 0 &&
  name.length <= 255 &&
  !name.startsWith('.') &&
  !/[\\/:\0-\x1f\x7f]/.test(name) &&
  !/[. ]$/.test(name)
export const relativeMarkdown = z
  .string()
  .min(4)
  .max(1024)
  .refine((file) => {
    const parts = file.split('/')
    return parts.length <= 25 && parts.every(validPart) && /\.md$/i.test(file)
  })

export const previewRequest = z.strictObject({ file: relativeMarkdown })
export type AppendPreview = { file: string; version: string; tail: string }
export const appendRequest = previewRequest.extend({
  id: z.string().min(1).max(512),
  request: z.uuid(),
  version: z.string().regex(/^[a-f0-9]{64}$/),
})
export type AppendRequest = z.infer<typeof appendRequest>
// The host always chooses the directory. A link contains neither an absolute
// path nor a file handle. Changing a note's text keeps its first heading.
export const insightLink = z
  .strictObject({
    title: z.string().min(1).max(120),
    enabled: z.boolean(),
    target: relativeMarkdown.optional(),
    request: z.uuid(),
    merge: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .optional(),
  })
  .refine((link) => !link.target || (!link.enabled && !link.merge))
export type InsightLink = z.infer<typeof insightLink>
export const inspectRequest = z.strictObject({
  id: z.string().min(1).max(512),
  action: z.enum(['inspect', 'write']),
  request: z.uuid(),
})
export type InspectRequest = z.infer<typeof inspectRequest>
export type NoteConnection = {
  available: boolean
  configured: boolean
  canBrowse: boolean
  canWrite: boolean
  canAppend?: boolean
  vault?: string
  folder: string
}
export type NoteList = { files: string[]; truncated: boolean }
export type NoteText = { body: string; modified: number }
export type NoteResult = {
  status:
    | 'appended'
    | 'duplicate'
    | 'saved'
    | 'current'
    | 'missing'
    | 'pending'
    | 'unavailable'
    | 'edited'
    | 'reflection'
    | 'conflict'
    | 'oversize'
    | 'changed'
  file?: string
  // Returned only on inspection of a linked file, never with workspace updates.
  external?: string
  version?: string
}
export const noteMessages: Record<NoteResult['status'], string> = {
  appended: '已追加到笔记末尾',
  duplicate: '这段内容已追加过，没有重复写入',
  saved: '已写入 Obsidian',
  current: '已与 Obsidian 一致',
  pending: '有更新待写入',
  missing: '还没有对应文件',
  unavailable: '暂时无法访问仓库',
  edited: '原文区已被修改，已暂停写入',
  reflection: 'Obsidian 有新的感悟',
  conflict: '两边的感悟都有修改',
  oversize: '文件超出 1 MB',
  changed: '记录已变化，请重新检查',
}
export type NoteReceipt = { id: string; request: string; result: NoteResult }

export function firstHeading(i: Insight) {
  const first = (i.polished?.trim() || i.text.trim()).split(/[\r\n。！？]/)[0]
  return Array.from(first).slice(0, 36).join('').trim() || insightKinds[i.kind]
}
export function noteName(i: Insight) {
  const title = Array.from(
    (i.obsidian?.title || firstHeading(i))
      .normalize('NFC')
      .replace(/[<>:"/\\|?*#^[\]\x00-\x1F\x7F]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  )
    .slice(0, 36)
    .join('')
    .replace(/[. ]+$/, '')
  return i.created + ' ' + (title || insightKinds[i.kind])
}
export function prepareInsight(
  i: Insight,
  keep: boolean,
  merge?: string,
  target?: string,
): Insight {
  return {
    ...i,
    obsidian: {
      title: i.obsidian?.title || firstHeading(i),
      enabled: keep,
      ...(!keep && target ? { target } : {}),
      request: crypto.randomUUID(),
      ...(keep && merge ? { merge } : {}),
    },
  }
}

// Only these explicit, user-authored fields become Markdown. In particular,
// don't expand project IDs into private project names or embed data URLs.
export function insightBody(i: Insight) {
  const lines = [
    '# ' + firstHeading(i),
    i.created + ' · ' + insightKinds[i.kind] + ' · #刻间/随手记',
  ]
  const add = (name: string, value?: string) => {
    if (value?.trim()) lines.push('## ' + name, value.trim())
  }
  add('原文', i.text)
  add('润色稿', i.polished)
  add('当时的背景', i.background)
  if (i.source?.trim()) lines.push('来源　' + i.source.trim())
  if (i.tags?.trim()) lines.push('标签　' + i.tags.trim())
  if (i.kind === 'friend' && i.friend) {
    const f = i.friend
    const details = [
      f.name.trim() && '交流对象　' + f.name.trim(),
      f.impact.trim() && '实际帮助　' + f.impact.trim(),
      f.thanks === 'pending'
        ? '待致谢'
        : f.thanks === 'sent'
          ? ('已致谢 ' + (f.thankedOn || '')).trim()
          : '',
    ].filter(Boolean)
    add('朋友交流', details.join('\n\n'))
  }
  add('提炼要点', i.principle)
  add('复习时问自己', i.question)
  add('下一次试试', i.action)
  if (i.reviewOn) lines.push('下次复习　' + i.reviewOn)
  if (i.reviews.length)
    add(
      '复习记录',
      i.reviews.map((r) => '### ' + r.day + '\n\n' + r.reflection).join('\n\n'),
    )
  return lines
    .join('\n\n')
    .replace(/\r\n?/g, '\n')
    .replaceAll('<!-- tickroom:', '&lt;!-- tickroom:')
}
// A category entry omits scheduling, task links, images and revision history.
export function appendContent(i: Insight) {
  const lines = ['### ' + i.created + ' · ' + insightKinds[i.kind]]
  if (i.text.trim()) lines.push(i.text.trim())
  if (i.polished?.trim()) lines.push('**润色稿**　' + i.polished.trim())
  if (i.background?.trim()) lines.push('**背景**　' + i.background.trim())
  if (i.reflection?.trim()) lines.push('**感悟**　' + i.reflection.trim())
  if (i.source?.trim()) lines.push('来源　' + i.source.trim())
  if (i.tags?.trim()) lines.push('标签　' + i.tags.trim())
  return lines
    .join('\n\n')
    .replace(/\r\n?/g, '\n')
    .replaceAll('<!-- tickroom', '&lt;!-- tickroom')
    .replaceAll('\0', '')
}
export function matchesAppend(
  item: Insight | undefined,
  request: AppendRequest,
): item is Insight {
  return (
    !!item?.obsidian &&
    item.id === request.id &&
    !item.obsidian.enabled &&
    item.obsidian.request === request.request &&
    item.obsidian.target === request.file
  )
}
export const thoughtHeader = '## 我的感悟'
export function insightMarkdown(i: Insight) {
  return (
    insightBody(i) +
    '\n\n' +
    thoughtHeader +
    '\n\n' +
    (i.reflection?.trim() || '') +
    '\n'
  )
}
