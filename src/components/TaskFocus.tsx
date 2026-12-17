import type { Task } from '../domain/model'
import { toggleFocus, useWorkspace } from '../store/workspace'
import { Icon } from './Icon'

export function TaskFocus({
  task,
  compact = false,
}: {
  task: Task
  compact?: boolean
}) {
  const timer = useWorkspace((s) => s.data.timer)
  const busy = timer.phase === 'running' || timer.phase === 'paused'
  if (
    task.done ||
    task.status === 'waiting' ||
    (busy && timer.taskId !== task.id)
  )
    return null
  const pause = timer.phase === 'running'
  const label = pause ? '暂停' : busy ? '继续' : '专注'
  return (
    <button
      type="button"
      className={compact ? 'startTask' : 'taskFocus'}
      title={busy ? label + '专注' : '开始专注'}
      aria-label={label + ' ' + task.title}
      onClick={() => (busy ? toggleFocus() : toggleFocus(task.source, task.id))}
    >
      <Icon name={pause ? 'pause' : 'play'} />
      {!compact && label}
    </button>
  )
}
