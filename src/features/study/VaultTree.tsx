import { useMemo, useState, useRef, useEffect } from 'react'
import { Icon } from '../../components/Icon'
import { insightFolder } from '../../domain/insightArchive'
import { noteHierarchy, hierarchyRows } from '../../domain/library'
export const group = (file: string) =>
  file.includes('/') ? file.slice(0, file.lastIndexOf('/')) : ''
export function noteLabel(file: string) {
  const label = file.split('/').at(-1)!.replace(/\.md$/i, '')
  if (group(file) !== insightFolder) return label
  return label.replace(/^\d{4}-\d\d-\d\d (.+) · [\da-f]{12}$/, '$1')
}
function locationLabel(file: string) {
  const parent = group(file)
  return parent === insightFolder &&
    /^\d{4}-\d\d-\d\d .+ · [\da-f]{12}\.md$/.test(file.split('/').at(-1)!)
    ? parent + '  ·  ' + file.split('/').at(-1)!.slice(0, 10)
    : parent || '根目录'
}

export function VaultTree({
  files,
  select,
  current,
  searchLabel,
  href,
  message,
  truncated,
}: {
  files: string[]
  select?: (file: string) => void
  current?: string
  searchLabel: string
  href?: (file: string) => string
  message?: string
  truncated?: boolean
}) {
  const [term, setTerm] = useState('')
  const searching = !!term.trim()
  const [all, setAll] = useState(false)
  const [exceptions, setExceptions] = useState(new Set<string>())
  const [limit, setLimit] = useState(120)
  const list = useRef<HTMLDivElement>(null)
  const tree = useMemo(() => noteHierarchy(files, term), [files, term])
  const isOpen = (path: string) => searching || all !== exceptions.has(path)
  const rows = useMemo(
    () => hierarchyRows(tree, isOpen),
    [tree, all, exceptions, searching],
  )
  useEffect(() => {
    setLimit(120)
    list.current?.scrollTo(0, 0)
  }, [term, all])
  useEffect(() => {
    if (!current) return
    setExceptions((prev) => {
      const next = new Set(prev)
      const parts = current.split('/')
      parts.pop()
      while (parts.length) {
        const key = parts.join('/')
        if (all) next.delete(key)
        else next.add(key)
        parts.pop()
      }
      return next
    })
  }, [current])
  function toggle(path: string) {
    const next = new Set(exceptions)
    if (next.has(path)) next.delete(path)
    else next.add(path)
    setExceptions(next)
  }
  const expanded = all || exceptions.size > 0
  return (
    <>
      <div className="libraryTools">
        <div>
          <Icon name="search" />
          <input
            type="search"
            aria-label={searchLabel}
            placeholder="按文件名或目录搜索"
            value={term}
            onChange={(e) => setTerm(e.target.value)}
          />
        </div>
        <small aria-live="polite">
          {message || tree.count + ' 篇' + (truncated ? ' · 部分文件' : '')}
        </small>
        {searching ? (
          <button type="button" className="link" onClick={() => setTerm('')}>
            清空搜索
          </button>
        ) : (
          tree.folders.size > 0 && (
            <button
              type="button"
              className="link"
              onClick={() => {
                setAll(!expanded)
                setExceptions(new Set())
              }}
            >
              {expanded ? '全部收起' : '全部展开'}
            </button>
          )
        )}
      </div>
      <div className="libraryList" ref={list}>
        {rows.slice(0, limit).map(({ path, depth, count }) => {
          const style = { paddingInlineStart: 8 + Math.min(depth, 6) * 14 }
          if (count)
            return (
              <button
                key={'d/' + path}
                className="noteBranch"
                style={style}
                type="button"
                title={path}
                aria-expanded={isOpen(path)}
                disabled={searching}
                onClick={() => toggle(path)}
              >
                <Icon name="chev" />
                <Icon name="folder" />
                <span>
                  <strong>{path.split('/').at(-1)}</strong>
                </span>
                <small>{count}</small>
              </button>
            )
          const label = noteLabel(path)
          const date =
            /^\d{4}-\d\d-\d\d /.test(path.split('/').at(-1)!) &&
            group(path) === insightFolder
          const content = (
            <>
              <Icon name="note" />
              <span>
                <strong>{label}</strong>
                {(searching || date || depth > 6) && (
                  <small>
                    {searching || depth > 6
                      ? locationLabel(path)
                      : path.split('/').at(-1)!.slice(0, 10)}
                  </small>
                )}
              </span>
              {href ? (
                <Icon name="external" />
              ) : current === path ? (
                <Icon name="check" />
              ) : null}
            </>
          )
          const props = { title: path, style, className: 'noteLeaf' }
          return href ? (
            <a key={path} {...props} href={href(path)}>
              {content}
            </a>
          ) : (
            <button
              key={path}
              {...props}
              type="button"
              aria-pressed={current === path}
              onClick={() => select?.(path)}
            >
              {content}
            </button>
          )
        })}
        {!message && !rows.length && (
          <p className="help">
            {files.length
              ? '没有匹配的笔记'
              : '仓库中还没有可见的 Markdown 文件'}
          </p>
        )}
        {limit < rows.length && (
          <button type="button" onClick={() => setLimit((n) => n + 120)}>
            显示更多
          </button>
        )}
      </div>
    </>
  )
}
