import { z } from 'zod'
import { relativeMarkdown } from './insightArchive.ts'

export const checkLabel = z
  .string()
  .min(1)
  .max(160)
  .refine(
    (t) =>
      t === t.trim() &&
      !/[\r\n\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(t),
  )
export interface CheckLine {
  title: string
  done: boolean
  offset: number
  number: number
  unique: boolean
}
// A Markdown task item is identified by the entire visible label, never a line
// number. Duplicate text, fenced code, front matter and examples are unsafe.
export function checkLines(body: string) {
  const rows: CheckLine[] = []
  const counts = new Map<string, number>()
  let fence = '',
    front = false,
    comment = false,
    hidden = false,
    block = ''
  let pos = 0,
    index = 0
  for (const line of body.split('\n')) {
    const text = line.replace(/^\uFEFF/, '').replace(/\r$/, '')
    const start = pos + Number(line.startsWith('\uFEFF'))
    pos += line.length + 1
    index++
    if (index === 1 && /^---\s*$/.test(text)) {
      front = true
      continue
    }
    if (front) {
      if (/^(---|\.\.\.)\s*$/.test(text)) front = false
      continue
    }
    if (fence) {
      const trimmed = text.trim()
      if (
        trimmed.length >= fence.length &&
        trimmed.split(fence[0]).join('') === ''
      )
        fence = ''
      continue
    }
    if (block) {
      if (text.toLowerCase().includes('</' + block + '>')) block = ''
      continue
    }
    if (!hidden && !comment) {
      const mark = text.match(/^\s*(`{3,}|~{3,})/)?.[1]
      if (mark) {
        fence = mark
        continue
      }
      const tag = text
        .match(/^\s*<(pre|code|script|style|textarea)(?:\s[^>]*)?>/i)?.[1]
        ?.toLowerCase()
      if (tag) {
        if (!text.toLowerCase().includes('</' + tag + '>')) block = tag
        continue
      }
    }
    if (!comment && (hidden || text.includes('%%'))) {
      if ((text.match(/%%/g) || []).length % 2 === 1) hidden = !hidden
      continue
    }
    if (comment || text.includes('<!--')) {
      comment =
        text.lastIndexOf('-->') < text.lastIndexOf('<!--') ||
        (comment && !text.includes('-->'))
      continue
    }
    const hit = text.match(
      /^( {0,3}(?:[-+*]|\d{1,6}[.)])[ \t]+\[)([ xX])\][ \t]+(.+)$/,
    )
    if (!hit) continue
    const title = hit[3].trim()
    if (!checkLabel.safeParse(title).success) continue
    counts.set(title, (counts.get(title) || 0) + 1)
    rows.push({
      title,
      done: hit[2] !== ' ',
      offset: start + hit[1].length,
      number: index,
      unique: false,
    })
  }
  for (const row of rows) row.unique = counts.get(row.title) === 1
  return rows
}
// A captured insight owns the generated prefix only. Keep hand-written
// tasks below its marker available, using offsets in the original document.
export function vaultLines(text: string) {
  const end = text.indexOf('<!-- tickroom:v1 ')
  return checkLines(text).filter((x) => x.offset > end)
}
export const checkAt = (text: string, title: string) =>
  checkLines(text).find((x) => x.unique && x.title === title)
export function markText(text: string, offset: number, done: boolean) {
  if (
    !/[ xX]/.test(text[offset] || '') ||
    text[offset - 1] !== '[' ||
    text[offset + 1] !== ']'
  )
    throw Error('勾选位置已变化。')
  return text.slice(0, offset) + (done ? 'x' : ' ') + text.slice(offset + 1)
}
export const vaultBinding = z.strictObject({
  file: relativeMarkdown,
  title: checkLabel,
  synced: z.boolean(),
  key: z.uuid(),
})
export type VaultBinding = z.infer<typeof vaultBinding>
export const checkVersion = z.string().regex(/^[0-9a-f]{64}$/)
export const checkRequest = z.strictObject({
  taskId: z.string().min(1).max(512),
  key: z.uuid(),
  synced: z.boolean(),
  expected: z.boolean(),
  version: checkVersion.optional(),
})
export type CheckRequest = z.infer<typeof checkRequest>
export type CheckReply =
  | { status: 'ready'; done: boolean; version: string }
  | { status: 'changed' | 'missing' | 'unavailable' | 'written' }
