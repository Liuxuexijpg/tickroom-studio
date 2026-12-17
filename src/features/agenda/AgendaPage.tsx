import { waitSummary, pendingFollowUps } from '../../domain/waiting'
import { openRow } from '../../components/TaskActions'
import {
  fromMinutes,
  scheduleConflicts,
  movableTasks,
} from '../../domain/planner'
import { noteUrl } from '../../domain/obsidian'
import { useMemo, useState } from 'react'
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

export function AgendaRow({ row, today }: { row: Entry; today: string }) {
  const { task, area, title, priority, due, kind } = row
  const goal = useWorkspace(
    (s) => task?.goalId && s.data.goals?.find((g) => g.id === task.goalId),
  )
  const binding = useWorkspace(
    (s) => task && s.data.topics.find((t) => t.id === task.source)?.obsidian,
  )
  const late = effectiveDate(due) && effectiveDate(due) < today
  const when = !due
    ? '未排期'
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
    task?.status === 'waiting' && !row.projected
      ? waitSummary(task, today)
      : '',
    followOnly(row) && task?.due ? '原截止 ' + task.due : '',
    task?.repeat && repeats[task.repeat],
    row.projected ? '重复预览' : '',
    task?.estimateMinutes ? task.estimateMinutes + ' 分钟' : '',
    goal && goal.name,
  ].filter(Boolean)
  return (
    <li
      className={'agendaRow a-' + area}
      onClick={(e) => openRow(e, () => open(row))}
    >
      {task && !row.projected && !followOnly(row) ? (
        <input
          type="checkbox"
          checked={false}
          aria-label={'完成 ' + title}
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
          'agendaDue ' + (late ? 'red' : due === today ? 'dueNow' : '')
        }
      >
        <time>
          {followOnly(row)
            ? '跟进 '
            : row.followUp && row.followUp === due
              ? '跟进与截止 '
              : row.followUp
                ? '截止 '
                : ''}
          {when} {!followOnly(row) && task?.time}
        </time>
        {late && (
          <small className="red">
            {followOnly(row) ? '跟进已过期' : '逾期'}{' '}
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
  const [anchor, setAnchor] = useState('')
  const [month, setMonth] = useState(false)
  const [inRange, setInRange] = useState(false)
  const [selected, setSelected] = useState('')
  const [filter, setFilter] = useState<Area | ''>('')
  const [order, setOrder] = useState<keyof typeof orderLabels>('smart')
  const at = anchor || today,
    ym = at.slice(0, 7)
  const entries = useMemo(() => agendaEntries(w), [w])
  const rows = entries
    .filter((row) => !filter || row.area === filter)
    .sort(agendaOrder(order, today))
  const dates = calendarDays(at, month)
  const grid = onCalendar(rows, dates)
  const conflicts = useMemo(
    () => scheduleConflicts(w, dates[0], dates.length),
    [w, dates[0], dates.length],
  )
  const overdueGoals = (w.goals || []).filter(
    (g) =>
      g.pct < 100 && movableTasks(w, g.id).some((t) => t.due && t.due < today),
  )
  const last = dates[dates.length - 1]
  const monthly = rows.filter(
    (r) =>
      r.due.length === 7 &&
      (month ? r.due === ym : r.due >= ym && r.due <= last.slice(0, 7)),
  )
  const visible = selected
    ? (grid.get(selected) || []).slice().sort(agendaOrder(order, today))
    : inRange
      ? rangeEntries([
          ...monthly,
          ...dates
            .filter((d) => !month || d.startsWith(ym))
            .flatMap((d) => grid.get(d) || []),
        ]).sort(agendaOrder(order, today))
      : rows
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
    (row) => row.due === today || row.followUp === today,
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
          rows.filter((r) => !r.due && !r.followUp).length +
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
                    due:
                      selected ||
                      (anchor && (!month || ym !== today.slice(0, 7))
                        ? anchor
                        : undefined),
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
        <div className={'agendaGrid ' + (month ? 'isMonth' : 'isWeek')}>
          {month &&
            Array.from('一二三四五六日').map((x) => (
              <small className="dayHead" key={x}>
                周{x}
              </small>
            ))}
          {dates.map((date) => {
            const items = grid.get(date) || []
            const limit = month ? 2 : 3
            const day = asDate(date)
            return (
              <button
                key={date}
                className={
                  'agendaDay ' +
                  (today === date ? 'isToday ' : '') +
                  (month && !date.startsWith(ym) ? 'otherMonth' : '')
                }
                aria-label={date + '，' + items.length + ' 项'}
                aria-pressed={date === selected}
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
                  {items.slice(0, limit).map((x) => (
                    <span
                      key={x.key}
                      className={
                        'dayItem a-' +
                        x.area +
                        (x.projected ? ' projection' : '')
                      }
                      title={(x.projected ? '重复预览 · ' : '') + x.title}
                    >
                      <i />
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
                        {followOnly(x)
                          ? '跟进 · '
                          : x.followUp === date
                            ? '跟进与截止 · '
                            : ''}
                        {!followOnly(x) && x.task?.time && x.task.time + ' '}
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
        {monthly.length > 0 && (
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
                  : '全部待办'}{' '}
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
          {order === 'smart'
            ? '逾期 → 今天 → 未来 7 天 → 更远 → 未排期，同组按优先级排列。'
            : order === 'priority'
              ? '高优先级在前，同级按日期和提醒时间排列。'
              : '最近到期的事项排在前面，未排期的放在最后。'}
          项目交付和验收默认高优先。
        </p>
        {visible.length ? (
          <ul>
            {visible.map((row) => (
              <AgendaRow
                key={row.key + '/' + row.due}
                row={row}
                today={today}
              />
            ))}
          </ul>
        ) : (
          <Empty>
            {selected
              ? '这天没有安排。点击上方「新任务」即可添加。'
              : '没有未完成的安排。'}
          </Empty>
        )}
      </section>
    </div>
  )
}
