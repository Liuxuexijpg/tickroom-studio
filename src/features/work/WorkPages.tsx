import { waitSummary, isWaiting } from '../../domain/waiting'
import { openRow } from '../../components/TaskActions'
import { ui, toggleTask } from '../../store/workspace'
import { itemTypes, statusLabels, type Task } from '../../domain/model'
export function TaskCheck({
  t,
  stage,
  archived,
}: {
  t: Task
  stage?: string
  archived?: boolean
}) {
  return (
    <div
      className={'taskLine ' + (t.done ? 'done' : '')}
      onClick={
        archived
          ? undefined
          : (e) => openRow(e, () => ui({ dialog: { kind: 'task', id: t.id } }))
      }
    >
      <input
        type="checkbox"
        aria-label={'完成 ' + t.title}
        disabled={archived}
        checked={t.done}
        onChange={() => toggleTask(t.id)}
      />
      <button
        disabled={archived}
        onClick={() => ui({ dialog: { kind: 'task', id: t.id } })}
      >
        {t.title}
        {isWaiting(t) && <span className="waitText">{waitSummary(t)}</span>}
      </button>
      <small>
        {t.itemType && t.itemType !== 'task'
          ? itemTypes[t.itemType] + ' · '
          : ''}
        {stage ? stage + ' · ' : ''}
        {t.done ? '已完成' : statusLabels[t.status]}
      </small>
    </div>
  )
}
