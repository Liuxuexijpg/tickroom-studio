import { useMemo, useRef, useState } from 'react'
import { History } from './NoteHistory'
import type { Reference } from '../../domain/knowledgeSchema'
import { ui, update, notify, useWorkspace } from '../../store/workspace'
import {
  refKey,
  referenceIndex,
  attachRef,
  editNote,
  modifyRecord,
  bindCheck,
  setFromCheck,
} from '../../domain/knowledge'
import { checkLines, markText } from '../../domain/checkLines'
import { sourceName } from '../../domain/selectors'

function openReference(ref: Reference) {
  const project = ref.project
  if (ref.type === 'task') ui({ dialog: { kind: 'task', id: ref.item } })
  else if (project && (ref.type === 'node' || ref.type === 'version'))
    ui({
      dialog: {
        kind: 'version',
        project,
        node: ref.node || ref.item,
        version: ref.type === 'version' ? ref.item : undefined,
      },
    })
  else if (project)
    ui({
      drawer: {
        kind: 'project',
        id: project,
        stage: ref.type === 'stage' ? ref.item : undefined,
      },
    })
}

export function SourceList() {
  const w = useWorkspace((s) => s.data)
  return (
    <>
      <option value="work">工作杂活</option>
      {w.projects
        .filter((p) => !p.archived)
        .map((p) => (
          <option key={p.id} value={p.id}>
            {p.name} · {p.stages[p.stage]}
          </option>
        ))}
      <option value="study">学习</option>
      {w.topics.map((t) => (
        <option key={t.id} value={t.id}>
          学习 · {t.name}
        </option>
      ))}
      <option value="life">生活</option>
    </>
  )
}
function NoteChecks({ name }: { name: string }) {
  const w = useWorkspace((s) => s.data)
  const checks = w.knowledge?.[name]?.checks || []
  const text = w.notes[name]
  const rows = useMemo(() => checkLines(text), [text])
  const primary = w.noteLinks?.[name]?.projectId
  const option = w.projects.some((p) => p.id === primary && !p.archived)
    ? primary
    : w.topics.find((x) => x.notes.includes(name))?.id
  const [source, pick] = useState(option || 'work')
  const [selected, choose] = useState('')
  const [existing, setExisting] = useState('')
  const [query, search] = useState('')
  const [error, warn] = useState('')
  if (!rows.length && !checks.length) return null
  function act(fn: () => void) {
    try {
      fn()
      warn('')
    } catch (e) {
      warn((e as Error).message)
    }
  }
  const orphaned = checks.filter(
    (c) =>
      !rows.some((r) => r.unique && r.title === c.title) ||
      !w.tasks.some((t) => t.id === c.task && !t.repeat),
  )
  function release(title: string) {
    update((w) =>
      modifyRecord(w, name, (record) => ({
        ...record,
        checks: record.checks?.filter((x) => x.title !== title),
      })),
    )
    notify('已解除联动，任务和原文保留')
  }
  const targets = w.tasks.filter(
    (t) =>
      !t.repeat &&
      !w.projects.some((p) => p.archived && p.id === t.source) &&
      !checks.some((r) => r.task === t.id) &&
      (t.title + sourceName(w, t.source))
        .toLowerCase()
        .includes(query.toLowerCase()),
  )
  return (
    <details className="noteBlock noteChecks">
      <summary>
        笔记待办 · {rows.filter((x) => x.done).length}/{rows.length} 已勾选 ·{' '}
        {checks.length} 已联动
      </summary>
      <small>可将一行待办转为任务。以后勾选任意一处，另一处跟着更新。</small>
      {orphaned.map((row) => (
        <div className="noteWarning" key={row.task}>
          需核对 · {row.title}（内容已变化、重名或任务失效）
          <button className="link" onClick={() => release(row.title)}>
            解除联动
          </button>
        </div>
      ))}
      {rows.map((row) => {
        const linked = checks.find((c) => c.title === row.title)
        const task =
          linked && row.unique
            ? w.tasks.find((t) => t.id === linked.task && !t.repeat)
            : undefined
        return (
          <div className="noteCheck" key={row.number}>
            <div className="noteTools">
              <label>
                <input
                  type="checkbox"
                  checked={row.done}
                  aria-label={'笔记勾选 ' + row.title}
                  onChange={(e) => {
                    const done = e.target.checked
                    act(() =>
                      update((current) => {
                        if (current.notes[name] !== text)
                          throw Error('正文已变化，请再试。')
                        return task
                          ? setFromCheck(current, task.id, done)
                          : editNote(
                              current,
                              name,
                              markText(text, row.offset, done),
                              Date.now(),
                              true,
                            )
                      }),
                    )
                  }}
                />
                <span>{row.title}</span>
              </label>
              {task ? (
                <>
                  <button
                    className="link blue"
                    title={task.title}
                    onClick={() =>
                      ui({ dialog: { kind: 'task', id: task.id } })
                    }
                  >
                    查看任务
                  </button>
                  <button className="link" onClick={() => release(row.title)}>
                    解除联动
                  </button>
                </>
              ) : !row.unique ? (
                <small>同名待办，请先区分</small>
              ) : linked ? null : (
                <button
                  onClick={() => {
                    choose(selected === row.title ? '' : row.title)
                    setExisting('')
                    search('')
                    warn('')
                  }}
                >
                  {selected === row.title ? '收起' : '转为任务'}
                </button>
              )}
            </div>
            {selected === row.title && row.unique && !linked && (
              <section className="checkSetup">
                <label>
                  新任务归属
                  <select value={source} onChange={(e) => pick(e.target.value)}>
                    <SourceList />
                  </select>
                </label>
                <button
                  className="primary"
                  onClick={() =>
                    act(() => {
                      update((w) =>
                        bindCheck(
                          w,
                          name,
                          row.title,
                          crypto.randomUUID(),
                          source,
                        ),
                      )
                      choose('')
                      notify('已创建任务并联动勾选')
                    })
                  }
                >
                  新建并联动
                </button>
                <details>
                  <summary>关联已有任务</summary>
                  <input
                    type="search"
                    aria-label="查找已有任务"
                    value={query}
                    onChange={(e) => {
                      search(e.target.value)
                      setExisting('')
                    }}
                    placeholder="任务或项目名"
                  />
                  <select
                    aria-label="选择已有任务"
                    value={existing}
                    onChange={(e) => setExisting(e.target.value)}
                  >
                    <option value="">选择已有任务</option>
                    {targets.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.done ? '已完成' : '未完成'} ·{' '}
                        {sourceName(w, t.source)} / {t.title}
                      </option>
                    ))}
                  </select>
                  <p>首次勾选状态与已有任务保持一致。</p>
                  <button
                    disabled={!existing}
                    onClick={() =>
                      act(() => {
                        update((w) =>
                          bindCheck(w, name, row.title, existing, source, true),
                        )
                        choose('')
                        notify('已关联当前任务')
                      })
                    }
                  >
                    关联并同步勾选
                  </button>
                </details>
              </section>
            )}
          </div>
        )
      })}
      {error && (
        <p role="alert" className="red">
          {error}
        </p>
      )}
    </details>
  )
}

export function NoteBody({ name }: { name: string }) {
  const w = useWorkspace((s) => s.data)
  const refs = w.knowledge?.[name]?.refs || []
  const body = w.notes[name]
  const box = useRef<HTMLTextAreaElement>(null)
  const first = useRef(true)
  const [error, warn] = useState('')
  const [picker, setPicker] = useState<{
    start?: number
    end?: number
    q: string
  }>()
  const [filter, tag] = useState('')
  const [index, highlight] = useState(0)
  const items = useMemo(
    () => referenceIndex(w),
    [w.projects, w.tasks, w.topics],
  )
  const available = items
    .filter(
      (v) =>
        (!filter || v.tag === filter) &&
        (!picker?.q ||
          (v.label + ' ' + v.context)
            .toLowerCase()
            .includes(picker.q.toLowerCase())) &&
        !refs.some((r) => refKey(v.ref) === refKey(r)),
    )
    .slice(0, 12)
  const choose = (item: (typeof items)[number]) => {
    if (!picker || !item) return
    const { start, end } = picker
    let caret: number | undefined
    try {
      update((w) => {
        if (w.notes[name] !== body) throw Error('正文已更新，请重新选择。')
        const next = attachRef(w, name, item.ref)
        if (start === undefined || end === undefined) return next
        const label = '@' + item.label + ' '
        caret = start + label.length
        return editNote(
          next,
          name,
          body.slice(0, start) + label + body.slice(end),
        )
      })
      warn('')
      setPicker(undefined)
      tag('')
      if (caret !== undefined)
        requestAnimationFrame(() => {
          box.current?.focus()
          box.current?.setSelectionRange(caret!, caret!)
        })
    } catch (e) {
      warn((e as Error).message)
    }
  }
  function inspect(value: string, end: number) {
    const last = value.slice(Math.max(0, end - 100), end)
    const match = last.match(/(?:^|[^a-zA-Z0-9_+.-])@([^\r\n@]{0,60})$/)
    if (match) {
      setPicker({ start: end - match[1].length - 1, end, q: match[1] })
      tag('')
      highlight(0)
    } else setPicker(undefined)
  }
  return (
    <>
      <div className="noteTools noteActions">
        <button
          onClick={() => {
            setPicker({ q: '' })
            tag('')
            highlight(0)
          }}
        >
          @ 关联
        </button>
        <button
          onClick={() => {
            const pos = box.current?.selectionStart ?? body.length
            const end = body.indexOf('\n', pos)
            const i = end < 0 ? body.length : end
            const addition =
              (i && !body.slice(0, i).endsWith('\n') ? '\n' : '') + '- [ ] '
            update((w) =>
              editNote(
                w,
                name,
                body.slice(0, i) + addition + body.slice(i),
                Date.now(),
                true,
              ),
            )
            requestAnimationFrame(() => {
              box.current?.focus()
              box.current?.setSelectionRange(
                i + addition.length,
                i + addition.length,
              )
            })
          }}
        >
          ＋ 待办
        </button>
        <small>正文自动保存 · 输入 @ 查找</small>
      </div>
      {!!refs.length && (
        <div className="noteTags">
          {refs.map((r) => {
            const id = refKey(r),
              item = items.find((x) => refKey(x.ref) === id)
            return (
              <span key={id}>
                <button
                  className="link blue"
                  title={item?.context}
                  disabled={!item}
                  onClick={() => openReference(r)}
                >
                  {item ? item.tag + ' · ' + item.label : '原关联已变化'}
                </button>
                <button
                  className="link"
                  aria-label={'移除关联 ' + item?.label}
                  onClick={() =>
                    update((w) =>
                      modifyRecord(w, name, (v) => ({
                        ...v,
                        refs: v.refs?.filter((x) => refKey(x) !== id),
                      })),
                    )
                  }
                >
                  ×
                </button>
              </span>
            )
          })}
        </div>
      )}
      {picker && (
        <section className="refPicker">
          <div className="noteTools">
            <input
              type="search"
              aria-label="搜索关联对象"
              placeholder="项目、阶段、任务、节点或版本"
              autoFocus={picker.start === undefined}
              value={picker.q}
              onChange={(e) => {
                setPicker({ ...picker, q: e.target.value })
                highlight(0)
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return
                if (e.key === 'Escape') setPicker(undefined)
                if (e.key === 'Enter' && available[index])
                  choose(available[index])
              }}
            />
            <button className="link" onClick={() => setPicker(undefined)}>
              取消
            </button>
          </div>
          <div className="noteTools">
            {['', '项目', '阶段', '任务', '节点', '版本'].map((t) => (
              <button
                key={t}
                aria-pressed={t === filter}
                onClick={() => {
                  tag(t)
                  highlight(0)
                }}
              >
                {t || '全部'}
              </button>
            ))}
          </div>
          <div className="refOptions">
            {available.map((row, i) => (
              <button
                key={refKey(row.ref)}
                aria-pressed={i === index}
                onClick={() => choose(row)}
              >
                <em>{row.tag}</em>
                <span>
                  {row.label}
                  <small>{row.context}</small>
                </span>
              </button>
            ))}
            {!available.length && (
              <p>没有匹配的对象。可换个关键词，或保留原文。</p>
            )}
          </div>
        </section>
      )}
      {error && (
        <p role="alert" className="red">
          {error}
        </p>
      )}
      <textarea
        ref={box}
        className="editor"
        aria-label="Markdown 正文"
        value={body}
        onBlur={() => {
          first.current = true
        }}
        onChange={(e) => {
          const text = e.target.value,
            pos = e.target.selectionStart
          try {
            update((w) => editNote(w, name, text, Date.now(), first.current))
            first.current = false
            warn('')
            inspect(text, pos)
          } catch (e) {
            warn((e as Error).message)
          }
        }}
        onKeyDown={(e) => {
          if (
            e.nativeEvent.isComposing ||
            e.keyCode === 229 ||
            !picker ||
            picker.start === undefined
          )
            return
          if (e.key === 'Escape') {
            e.preventDefault()
            setPicker(undefined)
          }
          if (!available.length) return
          if (
            e.key === 'Enter' &&
            (picker.q.trim() || index > 0) &&
            available[index]
          ) {
            e.preventDefault()
            choose(available[index])
          }
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            highlight(
              (i) =>
                (i + (e.key === 'ArrowDown' ? 1 : -1) + available.length) %
                available.length,
            )
          }
        }}
        onClick={() => setPicker(undefined)}
      />
      <NoteChecks name={name} />
      <History name={name} />
    </>
  )
}
