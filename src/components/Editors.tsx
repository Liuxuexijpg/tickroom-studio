import { useRef, type FormEvent } from 'react'
import { useWorkspace, ui, update, notify } from '../store/workspace'
import { active } from '../domain/selectors'
import {
  statusLabels,
  priorityLabels,
  type Status,
  type Priority,
  type Area,
  type Task,
  type Project,
} from '../domain/model'
import { dateKey } from '../domain/dates'
import { openNote } from '../features/notes/NotesPage'
const value = (f: FormData, key: string) => String(f.get(key) || '').trim()
function Actions() {
  return (
    <div className="actions">
      <button className="primary" type="submit">
        保存
      </button>
      <button type="button" onClick={() => ui({ dialog: null })}>
        取消
      </button>
    </div>
  )
}
export function TaskEditor({ id, source }: { id?: string; source?: string }) {
  const w = useWorkspace((s) => s.data),
    t = w.tasks.find((t) => t.id === id),
    ps = active(w)
  const archived = w.projects.find((p) => p.id === t?.source && p.archived)
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget),
      title = value(f, 'title'),
      src = value(f, 'source'),
      st = value(f, 'status')
    if (!title) return
    const area: Area =
      src === 'life'
        ? 'life'
        : src === 'study' || w.topics.some((p) => p.id === src)
          ? 'study'
          : 'work'
    const task: Task = {
      id: t?.id || crypto.randomUUID(),
      title,
      source: src,
      area,
      done: st === 'done',
      completedOn: st === 'done' ? t?.completedOn || dateKey() : undefined,
      status: st === 'done' ? t?.status || 'todo' : (st as Status),
      priority: value(f, 'priority') as Priority,
      due: value(f, 'due'),
    }
    update((w) => ({
      ...w,
      tasks: id
        ? w.tasks.map((x) => (x.id === id ? task : x))
        : [...w.tasks, task],
    }))
    ui({ dialog: null })
    notify('任务已保存')
  }
  return (
    <form onSubmit={submit}>
      <label>
        任务名称
        <input
          name="title"
          required
          pattern={'.*\\S.*'}
          maxLength={100}
          defaultValue={t?.title}
          autoFocus
        />
      </label>
      <label>
        所属项目 / 来源
        <select name="source" defaultValue={t?.source || source || 'work'}>
          {[
            { id: 'work', name: '工作杂活' },
            { id: 'study', name: '其他学习' },
            { id: 'life', name: '生活' },
            ...ps,
            ...(archived ? [archived] : []),
            ...w.topics,
          ].map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <div className="two">
        <label>
          优先级
          <select name="priority" defaultValue={t?.priority || 'medium'}>
            {Object.entries(priorityLabels).map(([v, n]) => (
              <option key={v} value={v}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label>
          到期日期
          <input name="due" type="date" defaultValue={t ? t.due : dateKey()} />
        </label>
      </div>
      <label>
        执行状态
        <select
          name="status"
          defaultValue={t?.done ? 'done' : t?.status || 'todo'}
        >
          {Object.entries({ ...statusLabels, done: '已完成' }).map(([v, n]) => (
            <option key={v} value={v}>
              {n}
            </option>
          ))}
        </select>
      </label>
      <Actions />
    </form>
  )
}
export function ProjectEditor({ id }: { id?: string }) {
  const w = useWorkspace((s) => s.data),
    p = w.projects.find((x) => x.id === id),
    stages = p?.stages || ['筹备', '推进', '验收'],
    dueRef = useRef<HTMLInputElement>(null),
    nameRef = useRef<HTMLInputElement>(null)
  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget),
      name = value(f, 'name'),
      delivery = value(f, 'delivery'),
      due = value(f, 'due')
    if (!name) return
    if (Boolean(delivery) !== Boolean(due)) {
      const el = (delivery ? dueRef : nameRef).current
      el?.setCustomValidity('请同时填写交付物和交付日期')
      el?.reportValidity()
      return
    }
    const project: Project = {
      id: p?.id || crypto.randomUUID(),
      name,
      color: p?.color || '#5b8cff',
      stages,
      stage: Number(value(f, 'stage')),
      progress: Number(value(f, 'progress')),
      block: value(f, 'block'),
      delivery,
      due,
      start: p?.start || dateKey(),
      archived: false,
    }
    update((w) => ({
      ...w,
      projects: id
        ? w.projects.map((x) => (x.id === id ? project : x))
        : [...w.projects, project],
    }))
    ui({ dialog: null })
    notify('项目已保存')
  }
  function archive() {
    if (!p) return
    if (
      w.timer.source === p.id &&
      ['running', 'paused'].includes(w.timer.phase)
    ) {
      notify('请先结束该项目的专注')
      return
    }
    update((w) => ({
      ...w,
      projects: w.projects.map((x) =>
        x.id === id ? { ...x, archived: true } : x,
      ),
      timer:
        w.timer.source === id
          ? {
              ...w.timer,
              source: active(w).find((x) => x.id !== id)?.id || w.topics[0].id,
            }
          : w.timer,
    }))
    ui({ drawer: null, dialog: null })
    notify('已归档，可在已归档列表中恢复')
  }
  return (
    <form
      onSubmit={save}
      onInput={() => {
        dueRef.current?.setCustomValidity('')
        nameRef.current?.setCustomValidity('')
      }}
    >
      <label>
        项目名称
        <input
          name="name"
          required
          pattern={'.*\\S.*'}
          maxLength={36}
          defaultValue={p?.name}
          autoFocus
        />
      </label>
      <div className="two">
        <label>
          当前阶段
          <select name="stage" defaultValue={p?.stage || 0}>
            {stages.map((n, i) => (
              <option key={i} value={i}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label>
          总进度（%）
          <input
            name="progress"
            type="number"
            min={0}
            max={100}
            required
            defaultValue={p?.progress || 0}
          />
        </label>
      </div>
      <label>
        阻塞原因
        <input
          name="block"
          maxLength={100}
          defaultValue={p?.block}
          placeholder="无阻塞时留空"
        />
      </label>
      <div className="two">
        <label>
          最近交付物
          <input
            name="delivery"
            ref={nameRef}
            maxLength={50}
            defaultValue={p?.delivery}
          />
        </label>
        <label>
          交付日期
          <input name="due" ref={dueRef} type="date" defaultValue={p?.due} />
        </label>
      </div>
      <Actions />
      {p && (
        <button type="button" onClick={archive}>
          归档项目
        </button>
      )}
    </form>
  )
}
export function NoteEditor({ topic }: { topic?: string }) {
  const w = useWorkspace((s) => s.data)
  function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const el = e.currentTarget.elements.namedItem('name') as HTMLInputElement,
      n = el.value.trim()
    if (!n || n in Object.prototype || Object.hasOwn(w.notes, n)) {
      el.setCustomValidity('请使用一个新的笔记名称')
      el.reportValidity()
      return
    }
    if (topic)
      update((w) => ({
        ...w,
        topics: w.topics.map((t) =>
          t.id === topic ? { ...t, notes: [...t.notes, n] } : t,
        ),
      }))
    openNote(n)
  }
  return (
    <form onSubmit={create}>
      <label>
        笔记名称
        <input
          name="name"
          required
          maxLength={60}
          onInput={(e) => e.currentTarget.setCustomValidity('')}
          autoFocus
        />
      </label>
      <Actions />
    </form>
  )
}
