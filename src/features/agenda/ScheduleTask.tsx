import { useState } from 'react'
import type { Task } from '../../domain/model'
import { same } from '../../domain/cloud'
import { trackDates } from '../../domain/scheduling'
import { useConfirmedAction } from '../worklog/commit'
import { ui, notify, useWorkspace } from '../../store/workspace'
export function ScheduleTask({ task, day }: { task: Task; day: string }) {
  const [plan, choose] = useState(day)
  const [start, from] = useState(task.plannedTime || '')
  const [end, to] = useState(task.plannedEnd || '')
  const tasks = useWorkspace((s) => s.data.tasks)
  const overlaps = tasks.filter(
    (t) =>
      t.id !== task.id &&
      !t.done &&
      t.plannedFor === plan &&
      t.plannedTime &&
      start &&
      start < (t.plannedEnd || t.plannedTime) &&
      t.plannedTime < (end || start),
  )
  const job = useConfirmedAction()
  function save(clear = false) {
    void job.submit(
      (w) => {
        const t = w.tasks.find((t) => t.id === task.id)
        if (
          !t ||
          t.done ||
          !same(t, task) ||
          w.projects.some((p) => p.id === t.source && p.archived)
        )
          throw Error('任务已经变化，请重新打开。')
        if (!clear && (!plan || (end && (!start || start >= end))))
          throw Error('请检查计划日期和起止时间。')
        const after = {
          ...t,
          plannedFor: clear ? undefined : plan,
          plannedTime: clear ? undefined : start || undefined,
          plannedEnd: clear ? undefined : end || undefined,
        }
        const data = trackDates(w, {
          ...w,
          tasks: w.tasks.map((x) => (x === t ? after : x)),
        })
        return {
          data,
          matches: (s) =>
            same(
              s.tasks.find((x) => x.id === t.id),
              data.tasks.find((x) => x.id === t.id),
            ),
        }
      },
      () => {
        ui({ dialog: null })
        notify(
          clear
            ? '已清除计划，截止日保留'
            : '已安排到 ' + plan + '，截止日保留',
        )
      },
    )
  }
  return (
    <form
      className="scheduleForm"
      data-unsaved={job.busy}
      onSubmit={(e) => {
        e.preventDefault()
        save()
      }}
    >
      <h3>{task.title}</h3>
      <p>
        只改计划，原截止日 {task.due || '未设'} {task.time} 不变。
        {task.repeat ? '只影响本次，后续重复规则保留。' : ''}
      </p>
      <fieldset disabled={job.busy}>
        <label>
          计划日期
          <input
            required
            type="date"
            value={plan}
            onChange={(e) => choose(e.target.value)}
          />
        </label>
        <div className="two">
          <label>
            开始时间
            <input
              type="time"
              value={start}
              onChange={(e) => from(e.target.value)}
            />
          </label>
          <label>
            结束时间
            <input
              type="time"
              value={end}
              onChange={(e) => to(e.target.value)}
            />
          </label>
        </div>
      </fieldset>
      {task.due && plan > task.due && (
        <p className="red">晚于截止日，仍会提示逾期。</p>
      )}
      {overlaps.length > 0 && (
        <p className="red">
          时间重叠 · {overlaps.map((t) => t.title).join('、')}
        </p>
      )}
      {job.error && <p className="red">{job.error}</p>}
      <div className="actions">
        {task.plannedFor && (
          <button type="button" disabled={job.busy} onClick={() => save(true)}>
            清除计划
          </button>
        )}
        <button className="primary" disabled={job.sending}>
          {job.waiting ? '核对保存' : '保存计划'}
        </button>
      </div>
    </form>
  )
}
