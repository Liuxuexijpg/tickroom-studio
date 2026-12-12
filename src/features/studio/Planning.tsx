import { useState, type FormEvent } from 'react'
import { update, useWorkspace } from '../../store/workspace'
export function Planning() {
  const goals = useWorkspace((s) => s.data.goals) || []
  const [name, setName] = useState('')
  function add(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    const goal = { id: crypto.randomUUID(), name: name.trim(), pct: 0 }
    update((w) => ({ ...w, goals: [...(w.goals || []), goal] }))
    setName('')
  }
  return (
    <>
      <h3>年度目标</h3>
      <form className="actions" onSubmit={add}>
        <label>
          目标名称
          <input
            maxLength={60}
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
        </label>
        <button>添加目标</button>
      </form>
      {goals.map((g) => (
        <section key={g.id} className="card">
          <h3>{g.name}</h3>
          <label>
            完成进度 · {g.pct}%
            <input
              type="range"
              min={0}
              max={100}
              value={g.pct}
              onChange={(e) => {
                const pct = Number(e.target.value)
                update((w) => ({
                  ...w,
                  goals: w.goals?.map((x) =>
                    x.id === g.id ? { ...x, pct } : x,
                  ),
                }))
              }}
            />
          </label>
          <button
            className="link"
            onClick={() =>
              update((w) => ({
                ...w,
                goals: w.goals?.filter((x) => x.id !== g.id),
              }))
            }
          >
            移除目标
          </button>
        </section>
      ))}
    </>
  )
}
export function TopicForm() {
  const [name, setName] = useState('')
  return (
    <form
      className="actions"
      onSubmit={(e) => {
        e.preventDefault()
        if (!name.trim()) return
        const topic = {
          id: crypto.randomUUID(),
          name: name.trim(),
          color: '#8d7cf0',
          notes: [],
        }
        update((w) => ({ ...w, topics: [...w.topics, topic] }))
        setName('')
      }}
    >
      <label>
        学习课题名称
        <input
          required
          maxLength={60}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <button>添加课题</button>
    </form>
  )
}
