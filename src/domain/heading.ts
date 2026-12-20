// Choose a readable break without losing the remainder or splitting an emoji.
export function splitHeading(raw: string, limit: number) {
  const text = raw.trim()
  if (text.length <= limit) return { title: text, extra: '' }
  const head = text.slice(0, limit).replace(/[\uD800-\uDBFF]$/, '')
  const stop = head.search(/[。！？!?\n]/)
  const comma = Math.max(
    head.lastIndexOf('，'),
    head.lastIndexOf(' '),
    head.lastIndexOf('、'),
  )
  const end = stop >= 5 ? stop + 1 : comma >= 10 ? comma + 1 : head.length
  return { title: text.slice(0, end).trim(), extra: text.slice(end).trim() }
}
