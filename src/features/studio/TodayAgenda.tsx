import { agendaEntries, agendaOrder } from '../../domain/agenda'
import { waitSummary } from '../../domain/waiting'
import { openRow } from '../../components/TaskActions'
import { TaskFocus } from '../../components/TaskFocus'
import { useState, memo } from 'react'
import { Action } from '../../components/Common'
import { Icon } from '../../components/Icon'
import { dayGap, dueLabel } from '../../domain/dates'
import { areas, statusLabels } from '../../domain/model'
import { deliveries } from '../../domain/selectors'
import { taskList } from '../../domain/taskList'
import {
  ui,
  navigate,
  openDelivery,
  toggleTask,
  useWorkspace,
} from '../../store/workspace'

export const TodayAgenda = memo(function TodayAgenda({ day }: { day: string }) {
  const w = useWorkspace((s) => s.data)
  const [area, setArea] = useState('all')
  const [expanded, setExpanded] = useState(false)
  const [allDates, setAllDates] = useState(false)
  const order = new Map(
    agendaEntries(w)
      .sort(agendaOrder('smart', day))
      .filter((r) => r.task)
      .map((x, i) => [x.id, i]),
  )
  const rows = taskList(w, '', '', '')
    .filter(({ task }) => !task.done && (area === 'all' || task.area === area))
    .sort((a, b) => order.get(a.task.id)! - order.get(b.task.id)!)
  const overdue = rows.filter(({ task }) => dayGap(task.due, day) < 0).length
  const due = rows.filter(({ task }) => dayGap(task.due, day) === 0).length
  const dates = deliveries(w).filter((d) => dayGap(d.due, day) <= 6)
  const busy = ['running', 'paused'].includes(w.timer.phase)
  return (
    <>
      <div className="subhead">
        <h3>
          待办任务 <small>{rows.length}</small>
        </h3>
        <Action click={() => navigate('agenda')}>总日程</Action>
      </div>
      <div className="seg filter" role="group" aria-label="按分区查看待办">
        {Object.entries({ all: '全部', ...areas }).map(([key, name]) => (
          <button
            key={key}
            aria-pressed={area === key}
            className={area === key ? 'on' : ''}
            onClick={() => {
              setArea(key)
              setExpanded(false)
            }}
          >
            {name}
          </button>
        ))}
      </div>
      {!!(overdue + due) && (
        <div className="dueCounts">
          {!!overdue && <strong className="red">逾期 {overdue} 项</strong>}
          {!!due && <span>今天到期 {due} 项</span>}
        </div>
      )}
      {rows.slice(0, expanded ? undefined : 4).map(({ task: t, origin }) => {
        const gap = dayGap(t.due)
        const current = busy && t.id === w.timer.taskId
        return (
          <div
            className={'homeTask' + (current ? ' current' : '')}
            key={t.id}
            onClick={(e) =>
              openRow(e, () => ui({ dialog: { kind: 'task', id: t.id } }))
            }
          >
            <input
              type="checkbox"
              checked={false}
              aria-label={'完成 ' + t.title}
              onChange={() => toggleTask(t.id)}
            />
            <button
              className="taskText"
              title={t.title}
              onClick={() => ui({ dialog: { kind: 'task', id: t.id } })}
            >
              <strong>{t.title}</strong>
              <small>
                {origin} · {waitSummary(t, day) || statusLabels[t.status]}
              </small>
            </button>
            <time
              dateTime={t.due || undefined}
              className={gap < 0 ? 'red' : gap === 0 ? 'blue' : ''}
            >
              {gap < 0 ? '逾期 ' + -gap + ' 天' : dueLabel(t.due)}
            </time>
            <TaskFocus task={t} compact />
          </div>
        )
      })}
      {!rows.length && <p className="empty">这个分类已清空。</p>}
      {rows.length > 4 && (
        <button
          className="more"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? '收起' : '查看全部 ' + rows.length + ' 项'}
        </button>
      )}
      <div className="subhead">
        <h3>交付与验收</h3>
        <Action click={() => navigate('timeline')}>时间轴</Action>
      </div>
      {dates.slice(0, allDates ? undefined : 3).map((d) => {
        const gap = dayGap(d.due, day)
        return (
          <button
            key={d.key}
            className="eventRow"
            onClick={() => openDelivery(d)}
          >
            <time
              dateTime={d.due}
              className={gap < 0 ? 'red' : gap === 0 ? 'amber' : ''}
            >
              {gap < 0 ? '逾期 ' + -gap + ' 天' : dueLabel(d.due)}
            </time>
            <span>
              <strong>{d.delivery || '项目交付'}</strong>
              <small>{d.name}</small>
            </span>
            <Icon name="chev" />
          </button>
        )
      })}
      {dates.length > 3 && (
        <button className="more" onClick={() => setAllDates(!allDates)}>
          {allDates ? '收起' : '查看全部 ' + dates.length + ' 个节点'}
        </button>
      )}
      {!dates.length && (
        <p className="help">暂无逾期或未来七天内的交付安排。</p>
      )}
    </>
  )
})
