import { useState } from 'react'
import {
  areas,
  priorityLabels,
  type Area,
  type Priority,
} from '../../domain/model'
import { notify, update, useWorkspace, ui } from '../../store/workspace'

export function GoalEditor({
  id,
  due,
  area,
}: {
  id?: string
  due?: string
  area?: Area
}) {
  const goal = useWorkspace((s) => s.data.goals?.find((g) => g.id === id))
  const [when, setWhen] = useState(goal?.due || due || '')
  const [month, setMonth] = useState(when.length === 7)
  const [pct, setPct] = useState(goal?.pct || 0)
  const [remove, setRemove] = useState(false)
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const form = new FormData(e.currentTarget)
        const name = String(form.get('name')).trim()
        if (!name) return
        const next = {
          id: id || crypto.randomUUID(),
          name,
          area: form.get('area') as Area,
          priority: form.get('priority') as Priority,
          due: when,
          pct,
        }
        update((w) => ({
          ...w,
          goals: id
            ? w.goals?.map((g) => (g.id === id ? next : g))
            : [...(w.goals || []), next],
        }))
        ui({ dialog: null })
        notify(pct === 100 ? '已达成目标，可在规划区查看' : '目标已保存')
      }}
    >
      <label>
        目标名称
        <input
          name="name"
          maxLength={100}
          defaultValue={goal?.name}
          required
          autoFocus
        />
      </label>
      <div className="two">
        <label>
          领域
          <select name="area" defaultValue={goal?.area || area || 'life'}>
            {Object.entries(areas).map(([key, v]) => (
              <option key={key} value={key}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          优先级
          <select name="priority" defaultValue={goal?.priority || 'medium'}>
            {Object.entries(priorityLabels).map(([key, v]) => (
              <option key={key} value={key}>
                {v}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="two">
        <label>
          时间精度
          <select
            value={month ? 'month' : 'date'}
            onChange={(e) => {
              setMonth(!month)
              setWhen(month ? '' : when.slice(0, 7))
            }}
          >
            <option value="date">具体日期</option>
            <option value="month">只定月份</option>
          </select>
        </label>
        <label>
          {month ? '目标月份' : '截止日期'}
          <input
            type={month ? 'month' : 'date'}
            value={when}
            onChange={(e) => setWhen(e.target.value)}
          />
        </label>
      </div>
      <label>
        完成进度 · {pct}%
        <input
          type="range"
          value={pct}
          min={0}
          max={100}
          onChange={(e) => setPct(Number(e.target.value))}
        />
      </label>
      <div className="actions">
        {goal && (
          <button
            type="button"
            className="red"
            onClick={() => {
              if (!remove) return setRemove(true)
              update((w) => ({
                ...w,
                goals: w.goals?.filter((g) => g.id !== id),
              }))
              ui({ dialog: null })
              notify('已移除目标')
            }}
          >
            {remove ? '确认移除' : '移除目标'}
          </button>
        )}
        <button className="primary">保存目标</button>
      </div>
    </form>
  )
}
