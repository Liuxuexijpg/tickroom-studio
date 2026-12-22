export type NoteBranch = {
  path: string
  folders: Map<string, NoteBranch>
  files: string[]
  count: number
}
export function noteHierarchy(files: string[], query = '') {
  const root: NoteBranch = { path: '', folders: new Map(), files: [], count: 0 }
  const needle = query.normalize().trim().toLowerCase()
  const order = new Intl.Collator('zh-CN', {
    numeric: true,
    sensitivity: 'base',
  })
  for (const path of [...new Set(files)]
    .filter((p) => p.normalize().toLowerCase().includes(needle))
    .sort(order.compare)) {
    const parts = path.split('/')
    parts.pop()
    let dir = root
    dir.count++
    for (const name of parts) {
      if (!dir.folders.has(name))
        dir.folders.set(name, {
          path: (dir.path ? dir.path + '/' : '') + name,
          folders: new Map(),
          files: [],
          count: 0,
        })
      dir = dir.folders.get(name)!
      dir.count++
    }
    dir.files.push(path)
  }
  return root
}

export function hierarchyRows(
  root: NoteBranch,
  isOpen: (path: string) => boolean,
) {
  const result: { path: string; depth: number; count: number }[] = []
  function visit(dir: NoteBranch, depth: number) {
    for (const child of dir.folders.values()) {
      result.push({ path: child.path, depth, count: child.count })
      if (isOpen(child.path)) visit(child, depth + 1)
    }
    for (const file of dir.files) result.push({ path: file, depth, count: 0 })
  }
  visit(root, 0)
  return result
}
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
