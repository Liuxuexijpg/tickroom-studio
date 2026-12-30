import type { Task, Waiting } from '../../domain/model'
import { offsetDate } from '../../domain/dates'
import {
  byFollowDate,
  isWaiting,
  waitSummary,
  pendingFollowUps,
} from '../../domain/waiting'
import { projectStep, sourceName } from '../../domain/selectors'
import { receiveMaterial } from '../../domain/taskList'
import { notify, ui, update, useWorkspace } from '../../store/workspace'

export function WaitingFields({
  value,
  change,
  due,
}: {
  value: Waiting
  change: (v: Waiting) => void
  due: string
}) {
  return (
    <fieldset className="waitFields">
      <legend>等待与跟进</legend>
      <label>
        等待对象
        <input
          name="waitContact"
          maxLength={120}
          placeholder="例如 ERP 团队"
          value={value.contact}
          onChange={(e) => change({ ...value, contact: e.target.value })}
        />
      </label>
      <label>
        所需材料或答复
        <textarea
          name="waitMaterial"
          maxLength={800}
          rows={2}
          placeholder="例如跨日重试的异常样单"
          value={value.material}
          onChange={(e) => change({ ...value, material: e.target.value })}
        />
      </label>
      <label>
        下次跟进日
        <input
          name="followUp"
          type="date"
          max="9999-12-31"
          value={value.followUp || ''}
          onChange={(e) =>
            change({ ...value, followUp: e.target.value || undefined })
          }
        />
      </label>
      <div className="waitDates">
        {['今天', '明天', '三天后', '暂不提醒'].map((title, i) => {
          const day = i === 3 ? null : offsetDate([0, 1, 3][i])
          return (
            <button
              key={title}
              type="button"
              aria-pressed={day === value.followUp}
              onClick={() => change({ ...value, followUp: day })}
            >
              {title}
            </button>
          )
        })}
      </div>
      <small>
        {value.followUp && due && value.followUp > due
          ? '跟进日晚于任务截止日。'
          : ''}
        {value.followUp === undefined
          ? '未选日期时标记为待补。'
          : value.followUp === null
            ? '已关闭跟进提醒。'
            : '到日显示在工作室与总日程。'}
        {due ? '任务仍在 ' + due + ' 截止。' : '任务尚未设截止日。'}
      </small>
    </fieldset>
  )
}
export function Received({ task }: { task: Task }) {
  if (!isWaiting(task) || task.dependencyHold) return null
  function receive() {
    const w = useWorkspace.getState().data
    const next = receiveMaterial(w, task)
    if (w === next) return notify('任务已变更，请重新查看')
    update(() => next)
    notify('已恢复进行中 · ' + task.title, () => {
      const latest = useWorkspace.getState().data
      const saved = next.tasks.find((t) => t.id === task.id)
      if (
        !saved ||
        !latest.tasks.includes(saved) ||
        latest.timer.taskId === task.id ||
        latest.projects.some((p) => p.id === task.source && p.archived)
      )
        return notify('任务已变化，无法撤销')
      update((data) => ({
        ...data,
        tasks: data.tasks.map((t) => (t === saved ? task : t)),
      }))
      notify('已恢复等待')
    })
  }
  return (
    <button
      type="button"
      className="link blue received"
      aria-label={'收到材料 ' + task.title}
      onClick={receive}
    >
      收到材料
    </button>
  )
}
export function WaitingList({ project }: { project?: string }) {
  const w = useWorkspace((s) => s.data)
  const p = w.projects.find((p) => p.id === project && !p.archived)
  const rows = project
    ? p
      ? projectStep(w, p).waiting
      : []
    : w.tasks
        .filter(
          (t) =>
            isWaiting(t) &&
            !w.projects.some((p) => p.id === t.source && p.archived),
        )
        .sort(byFollowDate)
  return (
    <div className="waitQueue">
      <p className="help">
        {p ? p.name + ' · ' + p.stages[p.stage] : '全部来源'} · {rows.length}{' '}
        项等待
      </p>
      {rows.map((t) => (
        <article key={t.id}>
          <button
            className="waitOpen"
            onClick={() =>
              ui({ dialog: { kind: 'task', id: t.id, enterWaiting: true } })
            }
          >
            <b>{t.title}</b>
            <span>{waitSummary(t)}</span>
            <small>
              {!p && sourceName(w, t.source) + ' · '}
              {t.due ? '截止 ' + t.due : '未设截止'}
            </small>
          </button>
          <Received task={t} />
        </article>
      ))}
      {!rows.length && <p className="empty">没有待跟进的事项。</p>}
    </div>
  )
}
export function DueFollowUps({
  today,
  except,
}: {
  today: string
  except?: string
}) {
  const w = useWorkspace((s) => s.data)
  const due = pendingFollowUps(w, today).filter((t) => t.id !== except)
  if (!due.length) return null
  return (
    <div className="followNotice">
      <button
        className="link"
        onClick={() => ui({ dialog: { kind: 'waiting' } })}
      >
        到期跟进 · {due.length} 项
      </button>
      {due.slice(0, 2).map((t) => (
        <button
          key={t.id}
          className="waitOpen"
          onClick={() =>
            ui({ dialog: { kind: 'task', id: t.id, enterWaiting: true } })
          }
        >
          {waitSummary(t, today)}
          <small>{t.title}</small>
        </button>
      ))}
    </div>
  )
}
