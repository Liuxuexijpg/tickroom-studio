import { waitSummary, pendingFollowUps } from '../../domain/waiting'
import { openRow } from '../../components/TaskActions'
import {
  fromMinutes,
  scheduleConflicts,
  movableTasks,
} from '../../domain/planner'
import { noteUrl } from '../../domain/obsidian'
import {
  useLayoutEffect,
  useMemo,
  useState,
  useRef,
  type DragEvent,
} from 'react'
import { Heading, Empty } from '../../components/Common'
import { Icon } from '../../components/Icon'
import {
  itemTypes,
  areas,
  repeats,
  priorityLabels,
  type Area,
} from '../../domain/model'
import {
  agendaEntries,
  agendaCompletions,
  followOnly,
  rangeEntries,
  agendaOrder,
  calendarDays,
  onCalendar,
  effectiveDate,
  orderLabels,
  type Entry,
} from '../../domain/agenda'
import { dateKey, dayGap, offsetDate } from '../../domain/dates'
import { asDate } from '../../domain/recurrence'
import {
  openDelivery,
  ui,
  useUI,
  useWorkspace,
  toggleTask,
  notify,
} from '../../store/workspace'
import { Capture } from './Capture'

const kindNames = {
  insight: '复习',
  task: '任务',
  goal: '目标',
  delivery: '交付',
  milestone: '验收',
}
const md = (s: string) =>
  Number(s.slice(5, 7)) + '月' + Number(s.slice(8)) + '日'
const days = '日一二三四五六'
function open(row: Entry) {
  if (row.archived && row.task)
    return ui({ drawer: { kind: 'project', id: row.task.source } })
  if (row.kind === 'insight')
    return ui({ dialog: { kind: 'insight', id: row.id, review: true } })
  if (row.kind === 'task') {
    ui({ dialog: { kind: 'task', id: row.id } })
    if (row.projected) notify('这是重复预览，编辑的是当前待办及后续安排')
  } else if (row.kind === 'goal') ui({ dialog: { kind: 'goal', id: row.id } })
  else openDelivery(row)
}

export function Reminder({ now }: { now: number }) {
  const w = useWorkspace((s) => s.data)
  const [closed, setClosed] = useState<string[]>([])
  const toast = useUI((s) => s.toast)
  if (toast) return null
  const at = new Date(now),
    today = dateKey(at),
    clock = at.toTimeString().slice(0, 5)
  const hidden = new Set(w.projects.filter((p) => p.archived).map((p) => p.id))
  const task = w.tasks.find(
    (t) =>
      !t.done &&
      !t.mutedInFamily &&
      !hidden.has(t.source) &&
      t.due === today &&
      t.time &&
      t.time <= clock &&
      !closed.includes(t.id + today + t.time),
  )
  if (!task) return null
  return (
    <aside className="dueReminder surface" role="status">
      <Icon name="clock" />
      <button
        className="link"
        onClick={() => ui({ dialog: { kind: 'task', id: task.id } })}
      >
        {task.time} · {task.title}
      </button>
      <button onClick={() => toggleTask(task.id)}>完成</button>
      <button
        aria-label="忽略本次提醒"
        onClick={() => setClosed([...closed, task.id + today + task.time])}
      >
        <Icon name="close" />
      </button>
    </aside>
  )
}

function canDrag(row: Entry) {
  return (
    !!row.task &&
    !row.task.done &&
    !row.archived &&
    !row.projected &&
    !followOnly(row)
  )
}
export function AgendaRow({
  row,
  today,
  dragging,
}: {
  row: Entry
  today: string
  dragging?: React.HTMLAttributes<HTMLLIElement>
}) {
  const { task, area, title, priority, due, kind } = row
  const goal = useWorkspace(
    (s) => task?.goalId && s.data.goals?.find((g) => g.id === task.goalId),
  )
  const binding = useWorkspace(
    (s) => task && s.data.topics.find((t) => t.id === task.source)?.obsidian,
  )
  const done = !!task?.done
  const late = !done && effectiveDate(due) && effectiveDate(due) < today
  const when = !due
    ? task?.plannedFor
      ? '无截止日'
      : '未排期'
    : due.length === 7
      ? due
      : due === today
        ? '今天'
        : dayGap(due, today) === 1
          ? '明天'
          : due.slice(0, 4) === today.slice(0, 4)
            ? md(due)
            : due
  const details = [
    task?.itemType ? itemTypes[task.itemType] : kindNames[kind],
    row.detail === areas[area] ? '' : row.detail,
    done && task?.due
      ? '原截止 ' + task.due + (task.time ? ' ' + task.time : '')
      : '',
    !done && task?.status === 'waiting' && !row.projected
      ? waitSummary(task, today)
      : '',
    !done && task?.plannedFor && !row.planned && !row.projected
      ? '计划 ' +
        task.plannedFor +
        (task.plannedTime
          ? ' ' +
            task.plannedTime +
            (task.plannedEnd ? '–' + task.plannedEnd : '')
          : '')
      : '',
    (followOnly(row) || row.planned) && task?.due ? '原截止 ' + task.due : '',
    !done && task?.repeat && repeats[task.repeat],
    row.projected ? '重复预览' : '',
    task?.estimateMinutes ? task.estimateMinutes + ' 分钟' : '',
    goal && goal.name,
  ].filter(Boolean)
  return (
    <li
      {...dragging}
      className={'agendaRow a-' + area + (done ? ' isCompleted' : '')}
      onClick={(e) => openRow(e, () => open(row))}
    >
      {task && !row.projected && !followOnly(row) ? (
        <input
          type="checkbox"
          checked={done}
          disabled={row.archived}
          aria-label={(done ? '重新打开 ' : '完成 ') + title}
          onChange={() => toggleTask(row.id)}
        />
      ) : (
        <Icon
          name={
            kind === 'insight'
              ? 'note'
              : kind === 'goal'
                ? 'target'
                : task
                  ? 'clock'
                  : 'flag'
          }
        />
      )}
      <span className="areaTag">{areas[area]}</span>
      <div className="agendaSubject">
        <button className="agendaLink" onClick={() => open(row)} title={title}>
          <b>{title}</b>
          <small>{details.join(' · ')}</small>
        </button>
        {task && canDrag(row) && (
          <button
            className="link scheduleGoal"
            aria-label={'安排时间 ' + task.title}
            onClick={() =>
              ui({
                dialog: {
                  kind: 'scheduleTask',
                  task,
                  day: task.plannedFor || today,
                },
              })
            }
          >
            <Icon name="clock" />
            排期
          </button>
        )}
        {kind === 'goal' && (
          <button
            className="link scheduleGoal"
            onClick={() => ui({ dialog: { kind: 'planner', goalId: row.id } })}
          >
            <Icon name="spark" />
            规划
          </button>
        )}
        {binding && (
          <a
            href={noteUrl(binding)}
            aria-label={'在 Obsidian 打开 ' + binding.file}
            title={binding.file}
          >
            <Icon name="book" />
            <span>Obsidian</span>
          </a>
        )}
      </div>
      <span className={'rank r-' + priority}>
        {priorityLabels[priority]}优先
      </span>
      <div
        className={
          'agendaDue ' +
          (done
            ? 'completedDate'
            : late
              ? 'red'
              : due === today
                ? 'dueNow'
                : '')
        }
      >
        <time>
          {row.planned
            ? '计划 '
            : followOnly(row)
              ? '跟进 '
              : row.followUp && row.followUp === due
                ? '跟进与截止 '
                : row.followUp
                  ? '截止 '
                  : ''}
          {done ? (
            due ? (
              when + '完成'
            ) : (
              '完成日未记录'
            )
          ) : (
            <>
              {when}{' '}
              {row.planned
                ? (task?.plannedTime || '') +
                  (task?.plannedEnd ? '–' + task.plannedEnd : '')
                : !followOnly(row) && task?.time}
            </>
          )}
        </time>
        {late && (
          <small className="red">
            {row.planned ? '计划已过' : followOnly(row) ? '跟进已过期' : '逾期'}{' '}
            {Math.abs(dayGap(effectiveDate(due), today))} 天
          </small>
        )}
      </div>
    </li>
  )
}

export function AgendaPage() {
  const w = useWorkspace((s) => s.data)
  const today = dateKey()
  const drag = useRef<Entry | null>(null)
  function dragProps(row: Entry) {
    if (!canDrag(row)) return {}
    return {
      draggable: true,
      onDragStart: (e: DragEvent) => {
        drag.current = row
        e.dataTransfer.effectAllowed = 'move'
        e.dataTransfer.setData('application/x-tickroom-plan', 'move')
      },
      onDragEnd: () => {
        drag.current = null
        document
          .querySelectorAll('.agendaDay.dropDate')
          .forEach((el) => el.classList.remove('dropDate'))
      },
    }
  }
  const [anchor, setAnchor] = useState('')
  const [month, setMonth] = useState(false)
  const [inRange, setInRange] = useState(false)
  const [selected, setSelected] = useState('')
  const [filter, setFilter] = useState<Area | ''>('')
  const [order, setOrder] = useState<keyof typeof orderLabels>('smart')
  const at = anchor || today,
    ym = at.slice(0, 7)
  const quickDue =
    selected ||
    (anchor && (!month || ym !== today.slice(0, 7)) ? anchor : today)
  useLayoutEffect(() => {
    ui({
      quickContext: {
        page: 'agenda',
        due: quickDue,
        source: filter || undefined,
      },
    })
    return () => {
      ui({ quickContext: undefined })
    }
  }, [quickDue, filter])
  const [status, setStatus] = useState<'all' | 'pending' | 'completed'>('all')
  const completed = useMemo(
    () => agendaCompletions(w).filter((r) => !filter || r.area === filter),
    [w, filter],
  )
  const entries = useMemo(() => agendaEntries(w), [w])
  const rows = entries
    .filter((row) => !filter || row.area === filter)
    .sort(agendaOrder(order, today))
  const dates = calendarDays(at, month)
  const allRows = [...rows, ...completed].sort(agendaOrder(order, today))
  const grid = onCalendar(allRows, dates)
  const matches = (r: Entry) =>
    status === 'all' || !!r.task?.done === (status === 'completed')
  const conflicts = useMemo(
    () => scheduleConflicts(w, dates[0], dates.length),
    [w, dates[0], dates.length],
  )
  const overdueGoals = (w.goals || []).filter(
    (g) =>
      !g.achievedOn &&
      g.pct < 100 &&
      movableTasks(w, g.id).some((t) => t.due && t.due < today),
  )
  const last = dates[dates.length - 1]
  const monthly = rows.filter(
    (r) =>
      r.due.length === 7 &&
      (month ? r.due === ym : r.due >= ym && r.due <= last.slice(0, 7)),
  )
  const scoped = selected
    ? (grid.get(selected) || []).slice().sort(agendaOrder(order, today))
    : inRange
      ? rangeEntries([
          ...monthly,
          ...dates
            .filter((d) => !month || d.startsWith(ym))
            .flatMap((d) => grid.get(d) || []),
        ]).sort(agendaOrder(order, today))
      : allRows
  const visible = scoped.filter(matches)
  const doneCount = scoped.filter((r) => r.task?.done).length
  function go(date: string) {
    setInRange(!!date)
    setSelected('')
    setAnchor(date)
  }
  function step(by: number) {
    if (!month) return go(offsetDate(by * 7, asDate(at)))
    const d = asDate(ym + '-01')
    d.setMonth(d.getMonth() + by)
    go(dateKey(d))
  }
  const late = rows.filter(
    (row) => row.due && effectiveDate(row.due) < today,
  ).length
  const todayCount = rows.filter(
    (row) =>
      row.due === today ||
      row.followUp === today ||
      row.task?.plannedFor === today,
  ).length
  const followCount = pendingFollowUps(w, today).filter(
    (t) => !filter || t.area === filter,
  ).length
  const title = month
    ? ym.slice(0, 4) + ' 年 ' + Number(ym.slice(5)) + ' 月'
    : at.slice(0, 4) + ' 年 ' + md(at) + ' – ' + md(last)
  return (
    <div className="agendaPage">
      <Heading
        title="总日程"
        sub={
          '今天 ' +
          todayCount +
          ' 项' +
          (followCount ? ' · 需跟进 ' + followCount + ' 项' : '') +
          '  ·  逾期 ' +
          late +
          ' 项  ·  未排期 ' +
          rows.filter((r) => !r.due && !r.followUp && !r.task?.plannedFor)
            .length +
          ' 项'
        }
        action={
          <div className="actions">
            <button
              className="planTrigger"
              onClick={() => ui({ dialog: { kind: 'planner' } })}
            >
              <Icon name="spark" />
              智能规划
            </button>
            <button
              onClick={() =>
                ui({
                  dialog: {
                    kind: 'goal',
                    area: filter || undefined,
                    due: selected || (month ? ym : undefined),
                  },
                })
              }
            >
              <Icon name="target" />
              新目标
            </button>
            <button
              className="primary"
              onClick={() =>
                ui({
                  dialog: {
                    kind: 'task',
                    due: quickDue,
                    quick: window.matchMedia('(max-width:760px)').matches,
                    source: filter || undefined,
                  },
                })
              }
            >
              <Icon name="plus" />
              新任务
            </button>
          </div>
        }
      />
      <Capture
        onAdded={() => {
          go('')
          setFilter('')
        }}
      />
      {(!!overdueGoals.length || !!conflicts.length) && (
        <details className="surface conflictBox">
          <summary>
            <Icon name="alert" />
            {[
              conflicts.length
                ? '当前日历有 ' +
                  conflicts.length +
                  (conflicts.length === 100 ? '+' : '') +
                  ' 处时间重叠'
                : '',
              overdueGoals.length
                ? overdueGoals.length + ' 个目标有逾期步骤'
                : '',
            ]
              .filter(Boolean)
              .join(' · ')}
            <small>查看与调整</small>
          </summary>
          {overdueGoals.map((g) => (
            <div key={g.id}>
              <span>{g.name}</span>
              <button
                onClick={() =>
                  ui({ dialog: { kind: 'planner', goalId: g.id } })
                }
              >
                重排待办
              </button>
            </div>
          ))}
          {conflicts.map(({ date, first, second }, i) => (
            <div key={i}>
              <span>
                {date} · {fromMinutes(Math.max(first.from, second.from))} –{' '}
                {fromMinutes(Math.min(first.to, second.to))}
              </span>
              {[first, second].map((b) => (
                <button
                  key={b.taskId}
                  onClick={() => ui({ dialog: { kind: 'task', id: b.taskId } })}
                >
                  {b.title}
                </button>
              ))}
            </div>
          ))}
          <small>
            包含重复预览和其他领域的时间占用。点击标题编辑当前待办及以后的重复安排。
          </small>
        </details>
      )}
      <section className="surface agendaCalendar">
        <div className="agendaTools">
          <div className="calNav">
            <button aria-label="上一页日历" onClick={() => step(-1)}>
              ‹
            </button>
            <button aria-label="下一页日历" onClick={() => step(1)}>
              ›
            </button>
            <h2>{title}</h2>
            <label className="jumpMonth" title="跳转月份">
              <Icon name="calendar" />
              <input
                aria-label="跳转月份"
                type="month"
                value={ym}
                onChange={(e) => {
                  if (e.target.value) {
                    go(e.target.value + '-01')
                    setMonth(true)
                  }
                }}
              />
            </label>
            <button onClick={() => go('')}>今天</button>
          </div>
          <div className="calView">
            <div className="areaFilter">
              {(['', ...Object.keys(areas)] as (Area | '')[]).map((a) => (
                <button
                  key={a}
                  className={'a-' + a}
                  aria-pressed={a === filter}
                  onClick={() => setFilter(a)}
                >
                  {a && <i />}
                  {a ? areas[a] : '全部'}
                </button>
              ))}
            </div>
            <div className="seg">
              {[false, true].map((v) => (
                <button
                  key={String(v)}
                  className={month === v ? 'selected' : ''}
                  onClick={() => {
                    if (v !== month) {
                      go(
                        selected ||
                          (v ? at : ym === today.slice(0, 7) ? '' : at),
                      )
                      setMonth(v)
                    }
                  }}
                >
                  {v ? '月' : '周'}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="agendaStatus" role="group" aria-label="日程状态">
          {(
            [
              ['all', '全部日程', scoped.length],
              ['pending', '待办', scoped.length - doneCount],
              ['completed', '已完成', doneCount],
            ] as const
          ).map(([key, label, n]) => (
            <button
              key={key}
              aria-pressed={status === key}
              onClick={() => setStatus(key)}
            >
              {key === 'completed' && <Icon name="check" />}
              {label} <b>{n}</b>
            </button>
          ))}
          <small>
            {selected
              ? md(selected)
              : inRange
                ? month
                  ? '当月'
                  : '这 7 天'
                : '所有日期'}{' '}
            · 按完成日回看
          </small>
        </div>
        <div className={'agendaGrid ' + (month ? 'isMonth' : 'isWeek')}>
          {month &&
            Array.from('一二三四五六日').map((x) => (
              <small className="dayHead" key={x}>
                周{x}
              </small>
            ))}
          {dates.map((date) => {
            const items = (grid.get(date) || []).filter(matches)
            const finished = items.filter((r) => r.task?.done)
            const limit = month ? 2 : 3
            const sample = items.slice(0, limit)
            if (finished.length && !sample.some((r) => r.task?.done))
              sample[limit - 1] = finished[0]
            const day = asDate(date)
            return (
              <button
                key={date}
                className={
                  'agendaDay ' +
                  (today === date ? 'isToday ' : '') +
                  (month && !date.startsWith(ym) ? 'otherMonth' : '')
                }
                aria-label={
                  date +
                  '，' +
                  items.length +
                  ' 项' +
                  (finished.length ? '，已完成 ' + finished.length + ' 项' : '')
                }
                aria-pressed={date === selected}
                onDragOver={(e) => {
                  if (!drag.current) return
                  e.preventDefault()
                  e.dataTransfer.dropEffect = 'move'
                  e.currentTarget.classList.add('dropDate')
                }}
                onDragLeave={(e) => {
                  if (
                    !(e.relatedTarget instanceof Node) ||
                    !e.currentTarget.contains(e.relatedTarget)
                  )
                    e.currentTarget.classList.remove('dropDate')
                }}
                onDrop={(e) => {
                  const task = drag.current?.task
                  drag.current = null
                  e.currentTarget.classList.remove('dropDate')
                  if (!task) return
                  e.preventDefault()
                  ui({ dialog: { kind: 'scheduleTask', task, day: date } })
                }}
                onClick={() => setSelected(selected === date ? '' : date)}
              >
                <span className="dayCaption">
                  {!month && (
                    <small>
                      {date === today ? '今天' : '周' + days[day.getDay()]}
                    </small>
                  )}
                  <b>{day.getDate()}</b>
                  {items.length > 0 && <em>{items.length}</em>}
                </span>
                <span className="dayItems">
                  {sample.map((x) => (
                    <span
                      key={x.key}
                      {...dragProps(x)}
                      className={
                        'dayItem a-' +
                        x.area +
                        (x.task?.done
                          ? ' isCompleted'
                          : x.projected
                            ? ' projection'
                            : '')
                      }
                      title={
                        (x.task?.done
                          ? '已完成 · '
                          : x.projected
                            ? '重复预览 · '
                            : '') + x.title
                      }
                    >
                      <i />
                      {x.task?.done && <Icon name="check" />}
                      {x.kind !== 'task' && (
                        <Icon
                          name={
                            x.kind === 'insight'
                              ? 'note'
                              : x.kind === 'goal'
                                ? 'target'
                                : 'flag'
                          }
                        />
                      )}
                      <span>
                        {x.planned
                          ? '计划 · ' + (x.task?.plannedTime || '') + ' '
                          : followOnly(x)
                            ? '跟进 · '
                            : x.followUp === date
                              ? '跟进与截止 · '
                              : ''}
                        {!x.task?.done &&
                          !x.planned &&
                          !followOnly(x) &&
                          x.task?.time &&
                          x.task.time + ' '}
                        {x.title}
                      </span>
                    </span>
                  ))}
                  {items.length > limit && (
                    <small>另有 {items.length - limit} 项</small>
                  )}
                </span>
              </button>
            )
          })}
        </div>
        {status !== 'completed' && monthly.length > 0 && (
          <div className="monthGoals">
            <small>按月规划</small>
            {monthly.map((x) => (
              <button
                key={x.key}
                className={'a-' + x.area}
                onClick={() => open(x)}
              >
                <Icon name="target" />
                {Number(x.due.slice(5))} 月 · {x.title}
              </button>
            ))}
          </div>
        )}
      </section>
      <section className="surface agendaList">
        <div className="agendaTools">
          <div className="calNav">
            <h2>
              {selected
                ? md(selected)
                : inRange
                  ? month
                    ? Number(ym.slice(5)) + ' 月安排'
                    : '这 7 天'
                  : status === 'completed'
                    ? '已完成任务'
                    : status === 'pending'
                      ? '全部待办'
                      : '全部日程'}{' '}
              <small>{visible.length}</small>
            </h2>
            {selected || inRange ? (
              <button
                className="link"
                onClick={() => {
                  setSelected('')
                  setInRange(false)
                }}
              >
                查看全部
              </button>
            ) : (
              <button className="link" onClick={() => setInRange(true)}>
                {month ? '只看当月' : '只看这 7 天'}
              </button>
            )}
          </div>
          <select
            aria-label="排序方式"
            value={order}
            onChange={(e) =>
              setOrder(e.target.value as keyof typeof orderLabels)
            }
          >
            {Object.entries(orderLabels).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </div>
        <p className="orderHint">
          {status === 'completed' ? (
            '按实际完成日显示，取消勾选可恢复待办。'
          ) : (
            <>
              {order === 'smart'
                ? '逾期 → 今天 → 未来 7 天 → 更远 → 未排期，同组按优先级排列。'
                : order === 'priority'
                  ? '高优先级在前，同级按日期和提醒时间排列。'
                  : '最近到期的事项排在前面，未排期的放在最后。'}
              项目交付和验收默认高优先。
              {status === 'all' && '已完成的任务按完成日列在最后。'}
            </>
          )}
        </p>
        {visible.length ? (
          <ul>
            {visible.map((row) => (
              <AgendaRow
                dragging={dragProps(row)}
                key={row.key + '/' + row.due}
                row={row}
                today={today}
              />
            ))}
          </ul>
        ) : (
          <Empty>
            {status === 'completed'
              ? '当前范围没有已完成的任务。'
              : selected
                ? '这天没有安排。点击上方「新任务」即可添加。'
                : '没有未完成的安排。'}
          </Empty>
        )}
      </section>
    </div>
  )
}
