// Navigation is always resolved against the visible index. Never send an
// arbitrary Markdown destination to the server as a filesystem path.
export function linkedFile(href: string, from: string, files: string[]) {
  const wiki = href.startsWith('#wiki:')
  let path: string
  try {
    path = decodeURIComponent(wiki ? href.slice(6) : href)
      .split('#')[0]
      .trim()
  } catch {
    return
  }
  if (!path || /[\\:\u0000-\u001f]/u.test(path) || path.startsWith('//')) return
  if (!/\.md$/i.test(path)) path += '.md'
  const parts = from.split('/').slice(0, -1)
  if (path.startsWith('/')) parts.length = 0
  for (const p of path.split('/')) {
    if (!p || p === '.') continue
    if (p === '..') {
      if (!parts.length) return
      parts.pop()
    } else parts.push(p)
  }
  const same = parts.join('/')
  if (files.includes(same)) return same
  if (files.includes(path)) return path
  if (!wiki) return
  const suffix = '/' + path.toLowerCase()
  const matches = files.filter((f) => ('/' + f.toLowerCase()).endsWith(suffix))
  return matches.length === 1 ? matches[0] : undefined
}
