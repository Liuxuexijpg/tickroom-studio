import { useMemo, useRef, useState } from 'react'
import { searchWorkspace } from '../domain/search'
import { ui, useWorkspace, navigate } from '../store/workspace'
import { Icon } from './Icon'

const types = {
  insight: '随手记',
  project: '项目',
  task: '任务',
  note: '笔记',
  milestone: '验收',
}
const symbols = {
  insight: 'note',
  project: 'folder',
  task: 'list',
  note: 'note',
  milestone: 'flag',
}
export function QuickSearch() {
  const w = useWorkspace((s) => s.data)
  const [query, setQuery] = useState('')
  const [cursor, setCursor] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const items = useMemo(() => searchWorkspace(w, query), [w, query])
  const index = Math.min(cursor, items.length - 1)
  function open(i: number) {
    const item = items[i]
    if (!item) return
    if (item.kind === 'project')
      ui({ dialog: null, drawer: { kind: 'project', id: item.id } })
    else if (item.kind === 'insight')
      ui({ dialog: { kind: 'insight', id: item.id } })
    else if (item.kind === 'task') ui({ dialog: { kind: 'task', id: item.id } })
    else if (item.kind === 'milestone')
      ui({ dialog: { kind: 'milestone', project: item.project, id: item.id } })
    else {
      navigate('notes')
      ui({ note: item.title, library: 'internal' })
    }
  }
  return (
    <section className="quickSearch">
      <div className="queryField">
        <Icon name="search" />
        <input
          autoFocus
          type="search"
          role="combobox"
          autoComplete="off"
          aria-label="搜索项目、任务和笔记"
          aria-controls="results"
          aria-expanded={items.length > 0}
          aria-activedescendant={index >= 0 ? 'result-' + index : undefined}
          placeholder="输入项目、任务、验收节点或笔记内容"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setCursor(0)
            list.current?.scrollTo(0, 0)
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || !items.length) return
            if (e.key === 'Enter') {
              e.preventDefault()
              open(index)
              return
            }
            if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
            e.preventDefault()
            const next =
              (index + (e.key === 'ArrowUp' ? -1 : 1) + items.length) %
              items.length
            setCursor(next)
            list.current?.children[next]?.scrollIntoView({ block: 'nearest' })
          }}
        />
      </div>
      <div ref={list} id="results" role="listbox" aria-label="匹配结果">
        {items.map((item, i) => (
          <button
            key={item.kind + ':' + (item.project || '') + ':' + item.id}
            id={'result-' + i}
            tabIndex={-1}
            role="option"
            aria-selected={index === i}
            onClick={() => open(i)}
            onMouseDown={(e) => e.preventDefault()}
          >
            <Icon name={symbols[item.kind]} />
            <span>
              <strong>{item.title}</strong>
              {item.detail && <small>{item.detail}</small>}
            </span>
            <small>{types[item.kind]}</small>
          </button>
        ))}
      </div>
      <div className="searchFoot">
        <small role="status">
          {query.trim()
            ? items.length
              ? '找到 ' + items.length + ' 条结果'
              : '没有匹配结果，试试更短的关键词。'
            : '仅在本机搜索，已归档项目及其任务除外。'}
        </small>
        {!!items.length && <small>↑ ↓ 选择　Enter 打开</small>}
      </div>
    </section>
  )
}
