export function dateKey(time = new Date()) {
  return [
    time.getFullYear(),
    String(time.getMonth() + 1).padStart(2, '0'),
    String(time.getDate()).padStart(2, '0'),
  ].join('-')
}
export function offsetDate(days: number, base = new Date()) {
  const d = new Date(base)
  d.setDate(d.getDate() + days)
  return dateKey(d)
}
export function dayGap(date: string, base = dateKey()) {
  return date
    ? Math.round(
        (Date.parse(date + 'T12:00:00Z') - Date.parse(base + 'T12:00:00Z')) /
          86400000,
      )
    : Infinity
}
export function dueLabel(date: string) {
  return !date
    ? '未排期'
    : dayGap(date) === 0
      ? '今天'
      : dayGap(date) === 1
        ? '明天'
        : date.slice(5).replace('-', '/')
}
export function weekStart(d: Date) {
  const r = new Date(d)
  r.setHours(0, 0, 0, 0)
  r.setDate(r.getDate() - ((r.getDay() + 6) % 7))
  return r
}
export function weekNo(d: Date) {
  const a = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()))
  a.setUTCDate(a.getUTCDate() + 4 - (a.getUTCDay() || 7))
  return Math.ceil(
    ((+a - Date.UTC(a.getUTCFullYear(), 0, 1)) / 86400000 + 1) / 7,
  )
}
export function duration(minutes: number) {
  const m = Math.round(minutes)
  return m >= 60
    ? Math.floor(m / 60) + 'h' + (m % 60 ? (m % 60) + 'm' : '')
    : m + 'm'
}
export function clock(seconds: number) {
  return [Math.floor(seconds / 60), seconds % 60]
    .map((n) => String(n).padStart(2, '0'))
    .join(':')
}
