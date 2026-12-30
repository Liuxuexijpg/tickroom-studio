import { nextNoteName } from '../../domain/knowledge'
import { useState } from 'react'
import { Icon } from '../../components/Icon'
import { TaskFocus } from '../../components/TaskFocus'
import { dateKey, dueLabel, offsetDate, clock } from '../../domain/dates'
import { trackDates } from '../../domain/scheduling'
import {
  remember,
  amend,
  todayActions,
  wrapUp,
  type WrapChoice,
  type WrapRow,
} from '../../domain/day'
import { same } from '../../domain/cloud'
import {
  priorityLabels,
  emptyReview,
  type Task,
  type Workspace,
} from '../../domain/model'
import { remaining } from '../../domain/focus'
import { splitHeading } from '../../domain/heading'
import { sourceName } from '../../domain/selectors'
import { waitSummary, isWaiting } from '../../domain/waiting'
import type { Thought } from '../../domain/inbox'
import {
  notify,
  update,
  ui,
  useWorkspace,
  toggleTask,
  toggleFocus,
  endFocus,
} from '../../store/workspace'
import { Moment } from '../studio/Moment'
import { PracticeLead } from '../study/practice/PracticeLead'
import { useConfirmedAction } from './commit'

export function ModeSwitch() {
  const nowOnly = useWorkspace((s) => !!s.data.nowOnly)
  const demo = useWorkspace((s) => !!s.preview)
  if (demo) return null
  return (
    <button
      className="modeSwap"
      title={nowOnly ? '查看全部工位' : '收起工位和概览'}
      onClick={() => {
        update((w) => ({ ...w, nowOnly: !nowOnly }))
        ui({ mode: 'today', large: false, drawer: null })
      }}
    >
      <Icon name={nowOnly ? 'grid' : 'target'} />
      {nowOnly ? '完整工作室' : '只看此刻'}
    </button>
  )
}
function openInbox() {
  ui({ dialog: { kind: 'inbox' } })
}
function wrap() {
  ui({ dialog: { kind: 'wrapUp' } })
}
export function InboxButton() {
  const count = useWorkspace((s) => Object.keys(s.data.inbox || {}).length)
  return (
    <button onClick={openInbox}>
      <Icon name="archive" />
      收件箱{count ? <b>{count}</b> : null}
    </button>
  )
}
export function DayMenu({ phone = false }: { phone?: boolean }) {
  const yesterday = offsetDate(-1)
  const first = useWorkspace((s) => s.data.reviews[yesterday]?.next)
  return (
    <div className="dayMenu">
      {first && (
        <details className="lastHandoff">
          <summary>
            昨天留给今天 · {first.slice(0, 24)}
            {first.length > 24 ? '…' : ''}
          </summary>
          <p>{first}</p>
        </details>
      )}
      <InboxButton />
      <button onClick={wrap}>
        <Icon name="moon" />
        收工
      </button>
      {phone && <ModeSwitch />}
    </div>
  )
}
export function PocketInput() {
  const [value, change] = useState('')
  const [error, warn] = useState('')
  const [id, next] = useState(() => crypto.randomUUID())
  return (
    <form
      className="dayCapture"
      onSubmit={(e) => {
        e.preventDefault()
        if (!value.trim()) return
        try {
          update((w) => remember(w, id, value))
          change('')
          next(crypto.randomUUID())
          warn('')
          notify('已放入收件箱')
        } catch (err) {
          warn(err instanceof Error ? err.message : '请检查输入。')
        }
      }}
    >
      <input
        aria-label="随手记待办"
        placeholder="先记一句，稍后整理"
        maxLength={500}
        value={value}
        onChange={(e) => change(e.target.value)}
      />
      <button className="primary" disabled={!value.trim()}>
        <Icon name="arrow" />
        收下
      </button>
      {error && (
        <span role="alert" className="red">
          {error}
        </span>
      )}
    </form>
  )
}
function InboxLine({ id, entry }: { id: string; entry: Thought }) {
  const [editing, edit] = useState(false)
  const [draft, write] = useState(entry.text)
  const [confirm, ask] = useState(false)
  const [note, markNote] = useState(false)
  const job = useConfirmedAction()
  function change(action: 'remove' | 'note' | 'edit') {
    void job.submit(
      (w) => {
        const data = amend(w, id, entry, action === 'edit' ? draft : undefined)
        const title = nextNoteName(
          w,
          '收件 · ' + entry.text.split('\n')[0].trim().slice(0, 60),
        )
        if (action === 'note')
          data.notes = { ...data.notes, [title]: entry.text }
        return {
          data,
          matches: (next) =>
            same(data.inbox?.[id], next.inbox?.[id]) &&
            (action !== 'note' || next.notes[title] === entry.text),
        }
      },
      () => {
        edit(false)
        notify(
          action === 'remove'
            ? '已移除收件'
            : action === 'edit'
              ? '已更新'
              : '已存入内置笔记',
        )
      },
    )
  }
  return (
    <article className="pocketRow">
      <small>
        {new Date(entry.at).toLocaleString('zh-CN', {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        })}
      </small>
      {editing ? (
        <form
          data-unsaved={draft !== entry.text}
          onSubmit={(e) => {
            e.preventDefault()
            change('edit')
          }}
        >
          <textarea
            aria-label="修改收件"
            autoFocus
            maxLength={500}
            rows={3}
            value={draft}
            disabled={job.busy}
            onChange={(e) => write(e.target.value)}
          />
          <div className="dayOps">
            <button
              type="button"
              disabled={job.busy}
              onClick={() => {
                edit(false)
                write(entry.text)
              }}
            >
              取消
            </button>
            <button className="primary" disabled={job.sending || !draft.trim()}>
              {job.waiting ? '核对保存' : '保存'}
            </button>
          </div>
        </form>
      ) : (
        <>
          <p>{entry.text}</p>
          {confirm || note ? (
            <div className="dayOps">
              <span>
                {note ? '存入内置笔记并移出收件箱？' : '从收件箱移除这条内容？'}
              </span>
              <button
                disabled={job.busy}
                onClick={() => {
                  ask(false)
                  markNote(false)
                }}
              >
                取消
              </button>
              <button
                className={note ? 'primary' : 'red'}
                disabled={job.sending}
                onClick={() => change(note ? 'note' : 'remove')}
              >
                {job.waiting ? '核对保存' : note ? '确认转笔记' : '确认移除'}
              </button>
            </div>
          ) : (
            <div className="dayOps">
              <button
                className="blue"
                onClick={() => {
                  const { title, extra } = splitHeading(entry.text, 100)
                  ui({
                    dialog: {
                      kind: 'task',
                      title,
                      description: extra,
                      fromInbox: { id, expected: entry },
                    },
                  })
                }}
              >
                <Icon name="list" />
                转任务
              </button>
              <button onClick={() => markNote(true)}>转笔记</button>
              <button onClick={() => edit(true)}>修改</button>
              <button aria-label="移除收件" onClick={() => ask(true)}>
                <Icon name="trash" />
              </button>
            </div>
          )}
        </>
      )}
      {job.error && (
        <p role="alert" className="red">
          {job.error}
        </p>
      )}
    </article>
  )
}
export function Pocket() {
  const rows = useWorkspace((s) => s.data.inbox)
  const [q, filter] = useState('')
  const all = Object.entries(rows || {}).sort((a, b) => b[1].at - a[1].at)
  const list = all.filter(([, v]) =>
    v.text.toLowerCase().includes(q.trim().toLowerCase()),
  )
  return (
    <section className="pocket">
      <p>先记一句，不用定日期。转为任务后才进入任务清单和日程。</p>
      <PocketInput />
      {!!all.length && (
        <input
          aria-label="搜索收件"
          type="search"
          placeholder={'搜索 ' + all.length + ' 条收件'}
          value={q}
          onChange={(e) => filter(e.target.value)}
        />
      )}
      {list.length ? (
        list.map(([id, entry]) => <InboxLine key={id} id={id} entry={entry} />)
      ) : (
        <div className="empty">
          {all.length ? '没有符合条件的收件' : '收件箱已清空'}
        </div>
      )}
    </section>
  )
}
function oneLine(w: Workspace, t: Task, today: string) {
  return [
    sourceName(w, t.source),
    isWaiting(t) ? waitSummary(t, today) : priorityLabels[t.priority] + '优先',
    t.plannedFor
      ? '计划 ' +
        dueLabel(t.plannedFor) +
        (t.plannedTime ? ' ' + t.plannedTime : '')
      : '',
    t.due ? (t.due < today ? '已过期 ' : '截止 ') + dueLabel(t.due) : '',
  ]
    .filter(Boolean)
    .join(' · ')
}
export function NowDesk({ now }: { now: number }) {
  const w = useWorkspace((s) => s.data)
  const [pinned, pin] = useState('')
  const day = dateKey(new Date(now))
  const active = ['running', 'paused'].includes(w.timer.phase)
  const list = todayActions(w, day)
  const t = active
    ? w.tasks.find((t) => t.id === w.timer.taskId)
    : list.find((t) => t.id === pinned) ||
      list.find(
        (t) => !isWaiting(t) && (!t.plannedFor || t.plannedFor <= day),
      ) ||
      list[0]
  const index = list.findIndex((x) => x.id === t?.id)
  return (
    <section className="nowDesk">
      <header>
        <h1>此刻</h1>
        <ModeSwitch />
      </header>
      <div className="nowFocus">
        <div>
          <span>
            <Icon name={active ? 'clock' : 'target'} />
            {active
              ? w.timer.phase === 'paused'
                ? '已暂停'
                : '专注中'
              : t
                ? isWaiting(t)
                  ? '等待跟进'
                  : '下一步'
                : '留点空白'}
          </span>
          {active && <b>{clock(remaining(w.timer, now))}</b>}
        </div>
        {t ? (
          <>
            <h2>{t.title}</h2>
            <p>{oneLine(w, t, day)}</p>
          </>
        ) : (
          <>
            <h2>
              {active ? sourceName(w, w.timer.source) : '今天没有待推进的事项'}
            </h2>
            <p>
              {active
                ? '这一轮只做这一件事。'
                : '可以先记个想法，也可以学一道题。'}
            </p>
          </>
        )}
        <div className="dayOps">
          {t ? (
            <>
              <TaskFocus task={t} />
              <button
                onClick={() => ui({ dialog: { kind: 'task', id: t.id } })}
              >
                {isWaiting(t) ? '去跟进' : '查看详情'}
              </button>
              {!isWaiting(t) && (
                <button className="blue" onClick={() => toggleTask(t.id)}>
                  <Icon name="check" />
                  完成
                </button>
              )}
            </>
          ) : active ? (
            <button className="primary" onClick={() => toggleFocus()}>
              {w.timer.phase === 'paused' ? '继续' : '暂停'}
            </button>
          ) : (
            <button
              onClick={() =>
                ui({ dialog: { kind: 'task', quick: true, due: day } })
              }
            >
              添加任务
            </button>
          )}
          {active && <button onClick={endFocus}>结束专注</button>}
          {!active && list.length > 1 && (
            <button
              className="link"
              onClick={() => pin(list[(index + 1) % list.length].id)}
            >
              换一项
            </button>
          )}
        </div>
      </div>
      <PocketInput />
      <DayMenu />
      {!active && <PracticeLead today={day} />}
      {!active && <Moment now={now} />}
    </section>
  )
}

export function CloseDay() {
  const [base] = useState(useWorkspace.getState().data)
  const [day] = useState(() => dateKey())
  const tomorrow = offsetDate(1, new Date(day + 'T12:00:00'))
  const [rows, edit] = useState<WrapRow[]>(() =>
    todayActions(base, day).map((task) => ({ task, choice: 'keep' })),
  )
  const [review, change] = useState(
    base.drafts[day] || base.reviews[day] || emptyReview(),
  )
  const [filter, choose] = useState<'work' | 'all'>('work')
  const [go, next] = useState(false)
  const job = useConfirmedAction()
  const changed = rows.filter((x) => x.choice !== 'keep')
  const visible = rows.filter((x) => filter === 'all' || x.task.area === 'work')
  const completed = base.tasks.filter(
    (t) =>
      t.done &&
      t.completedOn === day &&
      (t.area === 'work' || filter === 'all'),
  )
  const pending =
    changed.length > 0 ||
    !same(review, base.drafts[day] || base.reviews[day] || emptyReview())
  const patch = (row: WrapRow, v: Partial<WrapRow>) =>
    edit((items) => items.map((x) => (x === row ? { ...x, ...v } : x)))
  const summary = changed.map(
    ({ task, choice, date }) =>
      task.title +
      ' · ' +
      (choice === 'complete'
        ? '完成'
        : choice === 'follow'
          ? '跟进 ' + date
          : choice === 'due'
            ? '截止改为 ' + date
            : '计划 ' + (choice === 'tomorrow' ? tomorrow : date)),
  )
  function fill() {
    const move = rows.find(
      (x) =>
        x.choice === 'tomorrow' || (x.choice === 'plan' && x.date === tomorrow),
    )
    change({
      best:
        review.best ||
        [
          ...completed.map((t) => t.title),
          ...visible
            .filter((x) => x.choice === 'complete')
            .map((x) => x.task.title),
        ]
          .join('、')
          .slice(0, 1800),
      stuck:
        review.stuck ||
        visible
          .filter((x) => isWaiting(x.task))
          .map((x) => x.task.title)
          .join('、')
          .slice(0, 1800),
      next:
        review.next ||
        move?.task.title ||
        visible.find((x) => !isWaiting(x.task) && x.choice === 'keep')?.task
          .title ||
        '',
    })
  }
  function save(report: boolean) {
    next(report)
    void job.submit(
      (w) => {
        if (!same(w.reviews[day], base.reviews[day]))
          throw Error('今天的复盘已更新，请重新打开。')
        const data = trackDates(
          w,
          wrapUp(w, changed, day, review, base.drafts[day]),
          day,
        )
        return {
          data,
          matches: (after) =>
            same(after.drafts[day], data.drafts[day]) &&
            same(after.reviews[day], data.reviews[day]) &&
            changed.every(({ task }) =>
              same(
                after.tasks.find((t) => t.id === task.id),
                data.tasks.find((t) => t.id === task.id),
              ),
            ),
        }
      },
      () => {
        ui({ dialog: report ? { kind: 'report', type: 'daily' } : null })
        notify(
          changed.length
            ? '已更新 ' + changed.length + ' 项收工安排'
            : '今天收工了',
        )
      },
    )
  }
  return (
    <form
      className="wrapDay"
      data-unsaved={pending}
      onSubmit={(e) => {
        e.preventDefault()
        save(false)
      }}
    >
      <section className="wrapHead">
        <div>
          <small>{day}</small>
          <h3>
            完成 {completed.length} 项 · 待处理 {visible.length} 项
          </h3>
        </div>
        <select
          value={filter}
          aria-label="收工范围"
          onChange={(e) => choose(e.target.value as 'work' | 'all')}
        >
          <option value="work">仅工作</option>
          <option value="all">全部领域</option>
        </select>
      </section>
      <fieldset disabled={job.busy}>
        <p className="help">
          安排明天做会保留原截止日。选「改截止日」才会更改任务期限。等待事项可改跟进日期。
        </p>
        <div className="dayOps">
          <button
            type="button"
            onClick={() =>
              edit(
                rows.map((x) =>
                  x.choice === 'keep' &&
                  visible.includes(x) &&
                  !isWaiting(x.task) &&
                  x.task.id !== base.timer.taskId
                    ? { ...x, choice: 'tomorrow' }
                    : x,
                ),
              )
            }
          >
            将本页未选任务排到明天
          </button>
          <button
            type="button"
            className="link"
            onClick={() =>
              edit(rows.map(({ task }) => ({ task, choice: 'keep' })))
            }
          >
            重置安排
          </button>
        </div>
        {!visible.length && <div className="empty">这部分无需再安排。</div>}
        {visible.map((row) => {
          const t = row.task
          const target =
            row.choice === 'tomorrow'
              ? tomorrow
              : row.choice === 'plan'
                ? row.date
                : ''
          return (
            <div key={t.id} className="wrapLine">
              <div>
                <strong>{t.title}</strong>
                <small>{oneLine(base, t, day)}</small>
                {t.due && target && target > t.due && (
                  <small className="red">晚于原截止日，仍会提示逾期。</small>
                )}
              </div>
              <select
                aria-label={'收工安排 ' + t.title}
                value={row.choice}
                onChange={(e) =>
                  patch(row, {
                    choice: e.target.value as WrapChoice,
                    date: tomorrow,
                  })
                }
              >
                <option value="keep">保持原样</option>
                {isWaiting(t) ? (
                  t.dependencyHold ? null : (
                    <option value="follow">调整跟进日</option>
                  )
                ) : (
                  <>
                    <option value="complete">标为已完成</option>
                    <option value="tomorrow">安排明天做</option>
                    <option value="plan">另选计划日</option>
                  </>
                )}
                {!t.repeat && <option value="due">改截止日</option>}
              </select>
              {['follow', 'plan', 'due'].includes(row.choice) && (
                <input
                  aria-label={'指定日期 ' + t.title}
                  type="date"
                  required
                  min={tomorrow}
                  value={row.date || ''}
                  onChange={(e) => patch(row, { date: e.target.value })}
                />
              )}
            </div>
          )
        })}
        <header>
          <h3>给明天留句话</h3>
          <button type="button" onClick={fill}>
            用今天的记录补空白
          </button>
        </header>
        {(['next', 'best', 'stuck'] as const).map((k, i) => (
          <label key={k}>
            {['明天第一步', '今天的进展', '待解决的卡点'][i]}
            <textarea
              rows={i ? 1 : 2}
              value={review[k]}
              maxLength={2000}
              onChange={(e) => change({ ...review, [k]: e.target.value })}
            />
          </label>
        ))}
      </fieldset>
      {!!summary.length && (
        <div className="wrapCheck">
          <strong>将更新 {summary.length} 项</strong>
          {summary.map((s, i) => (
            <p key={i}>{s}</p>
          ))}
        </div>
      )}
      <small>
        复盘保存在个人工作区。「继续写日报」会打开工作版草稿，归档前可编辑。
      </small>
      {job.error && (
        <p className="red" role="alert">
          {job.error}
        </p>
      )}
      <div className="dayOps">
        {job.waiting ? (
          <button disabled={job.sending} type="button" onClick={() => save(go)}>
            核对本次保存
          </button>
        ) : (
          <>
            <button
              disabled={job.sending}
              type="button"
              onClick={() => save(true)}
            >
              保存并继续写日报
            </button>
            <button className="primary" disabled={job.sending}>
              确认收工
            </button>
          </>
        )}
      </div>
    </form>
  )
}
