import { useState } from 'react'
import { downstream, dependencies } from '../../domain/dependencies'
import { sourceName } from '../../domain/selectors'
import { useWorkspace, ui } from '../../store/workspace'
import type { Task, Project } from '../../domain/model'
export function DependencyChoice({
  current,
  selected,
  set,
}: {
  current?: Task
  selected: string[]
  set: (ids: string[]) => void
}) {
  const w = useWorkspace((s) => s.data)
  const [q, search] = useState('')
  const children = current ? downstream(w, current.id) : []
  const forbidden = new Set(children.map((t) => t.id))
  const potential = w.tasks.filter(
    (t) =>
      t.area === 'work' &&
      t.id !== current?.id &&
      !t.repeat &&
      !forbidden.has(t.id),
  )
  const visible = potential.filter((t) => selected.includes(t.id))
  const candidates = potential.filter(
    (t) =>
      !selected.includes(t.id) &&
      !w.projects.some((p) => p.id === t.source && p.archived) &&
      (q
        ? (sourceName(w, t.source) + ' ' + t.title)
            .toLowerCase()
            .includes(q.toLowerCase())
        : !t.done),
  )
  const count = visible.filter((t) => !t.done).length
  return (
    <details className="dependencyChoice">
      <summary>
        前置任务
        {count ? ' · 等待 ' + count + ' 项' : visible.length ? ' · 已满足' : ''}
        {!!children.length && ' · 影响 ' + children.length + ' 项'}
      </summary>
      <p>
        可以跨项目选择。前置全部完成时，自动解除依赖等待。人工设置的等待仍需自己跟进。
      </p>
      <input
        type="search"
        placeholder="搜索任务或项目，含已完成项"
        aria-label="搜索前置任务"
        value={q}
        onChange={(e) => search(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.preventDefault()
        }}
      />
      <div className="relationList">
        {[...visible, ...candidates.slice(0, 30)].map((t) => {
          const checked = selected.includes(t.id)
          return (
            <label key={t.id}>
              <input
                type="checkbox"
                checked={checked}
                disabled={!checked && selected.length >= 40}
                onChange={(e) =>
                  set(
                    e.target.checked
                      ? [...selected, t.id]
                      : selected.filter((x) => x !== t.id),
                  )
                }
              />
              <span>
                {t.title}
                <small>
                  {sourceName(w, t.source)} ·{' '}
                  {t.done
                    ? '已完成'
                    : t.status === 'waiting'
                      ? '等待中'
                      : '未完成'}{' '}
                  {t.due}
                </small>
              </span>
            </label>
          )
        })}
        {!visible.length && !candidates.length && (
          <p>没有可选的单次工作任务。已排除当前任务和依赖它的步骤。</p>
        )}
      </div>
      {candidates.length > 30 && (
        <small>显示前 30 项，请输入关键词缩小范围。</small>
      )}
      {!!children.length && (
        <p>
          后续任务 ·{' '}
          {children
            .map((t) => sourceName(w, t.source) + ' / ' + t.title)
            .join('、')}
        </p>
      )}
    </details>
  )
}
export function DependencyImpact({ project }: { project?: Project }) {
  const w = useWorkspace((s) => s.data)
  const related = w.tasks.filter(
    (t) => t.area === 'work' && !t.done && t.dependsOn?.length,
  )
  const edges = related.flatMap((t) =>
    dependencies(w, t)
      .filter(
        (prev) =>
          !prev.done &&
          (!project || prev.source === project.id || t.source === project.id),
      )
      .map((prev) => ({ t, prev })),
  )
  const blocked = [...new Set(edges.map((r) => r.t))]
  const sources = [...new Set(edges.map((r) => r.prev))]
  const [direction, choose] = useState<'before' | 'after'>('before')
  if (!edges.length) return null
  function open(t: Task) {
    const archived = w.projects.find((p) => p.id === t.source && p.archived)
    if (archived) ui({ drawer: { kind: 'project', id: t.source } })
    else ui({ dialog: { kind: 'task', id: t.id } })
  }
  const tasks = direction === 'before' ? blocked : sources
  return (
    <details className="dependencyImpact">
      <summary>
        依赖跟踪 · {blocked.length} 项等待 ·{' '}
        {new Set(blocked.map((t) => t.source)).size} 个来源
      </summary>
      <div className="dayOps">
        <button
          aria-pressed={direction === 'before'}
          onClick={() => choose('before')}
        >
          我在等谁
        </button>
        <button
          aria-pressed={direction === 'after'}
          onClick={() => choose('after')}
        >
          谁在等我
        </button>
      </div>
      {tasks.map((task) => {
        const after = downstream(w, task.id).filter((t) => !t.done)
        const list =
          direction === 'before'
            ? edges.filter((e) => e.t === task).map((e) => e.prev)
            : after
        return (
          <article key={task.id}>
            <button className="link" onClick={() => open(task)}>
              {sourceName(w, task.source)} / {task.title}
            </button>
            <small>
              {direction === 'before' ? '等待' : '直接或间接影响'} {list.length}{' '}
              项 · 涉及{' '}
              {
                new Set(
                  list.filter((t) => t.source !== 'work').map((t) => t.source),
                ).size
              }{' '}
              个项目
            </small>
            {list.map((x) => (
              <button className="link blue" key={x.id} onClick={() => open(x)}>
                ↳ {sourceName(w, x.source)} / {x.title} {x.due}
              </button>
            ))}
          </article>
        )
      })}
    </details>
  )
}
