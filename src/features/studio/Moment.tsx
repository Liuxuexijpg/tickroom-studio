import { useMemo, useState } from 'react'
import {
  useWorkspace,
  notify,
  openPractice,
  update,
  ui,
  toggleFocus,
  confirmWrite,
} from '../../store/workspace'
import type { Project } from '../../domain/model'
import { projectStep, sourceName } from '../../domain/selectors'
import { dateKey, offsetDate } from '../../domain/dates'
import {
  delayedWork,
  fitTasks,
  staleProjects,
  snooze,
} from '../../domain/moment'
import { openStep } from '../work/ProjectBrief'
import { Icon } from '../../components/Icon'

function postpone(p: Project, until: string) {
  try {
    update((w) => snooze(w, p, until))
    void confirmWrite((w) =>
      w.projects.some((x) => x.id === p.id && (x.remindAfter || '') === until),
    ).then(
      () =>
        notify(
          until ? '已暂缓提醒至 ' + until + '，交付日不变' : '已恢复项目提醒',
        ),
      () => notify('请核对提醒的同步结果'),
    )
  } catch (e) {
    notify((e as Error).message)
  }
}
export function PausedProject({ p }: { p: Project }) {
  if (p.archived || !p.remindAfter || p.remindAfter <= dateKey()) return null
  return (
    <div className="snoozed">
      暂缓推荐至 {p.remindAfter}
      <button className="link blue" onClick={() => postpone(p, '')}>
        恢复提醒
      </button>
    </div>
  )
}
function StaleItem({ p, days }: { p: Project; days: number }) {
  const w = useWorkspace((s) => s.data)
  const step = projectStep(w, p)
  const [date, pick] = useState(offsetDate(3))
  const [open, show] = useState(false)
  return (
    <section className="momentHint">
      <button
        className="link"
        onClick={() => ui({ drawer: { kind: 'project', id: p.id } })}
      >
        {p.name}
      </button>
      <small>
        {days} 天未见推进记录 · {p.returnPoint?.next || step.title}
      </small>
      <div className="momentActions">
        <button
          className="link blue"
          onClick={() => {
            if (!p.returnPoint) openStep(p, step)
            else ui({ drawer: { kind: 'project', id: p.id } })
          }}
        >
          接着做
        </button>
        <button className="link" onClick={() => show(!open)}>
          {open ? '取消' : '稍后提醒'}
        </button>
      </div>
      {open && (
        <>
          <div className="momentActions">
            <input
              aria-label={'暂缓至 ' + p.name}
              type="date"
              min={offsetDate(1)}
              value={date}
              onChange={(e) => pick(e.target.value)}
            />
            <button
              disabled={!date || date <= dateKey()}
              onClick={() => postpone(p, date)}
            >
              暂缓至该日
            </button>
          </div>
          <small>只暂缓空档推荐与项目提醒，原排期和截止提醒保留。</small>
        </>
      )}
    </section>
  )
}
export function Moment({ now }: { now: number }) {
  const w = useWorkspace((s) => s.data)
  const [budget, pick] = useState(0),
    [at, change] = useState(0)
  const today = dateKey(new Date(now))
  const [more, expand] = useState(false)
  const delays = useMemo(() => delayedWork(w), [w])
  const idle = useMemo(() => staleProjects(w, today), [w, today])
  const minute = Math.floor(now / 60000)
  const rows = useMemo(
    () => (budget ? fitTasks(w, budget, minute * 60000) : []),
    [w, budget, minute],
  )
  const t = rows[at % Math.max(rows.length, 1)]
  if (w.timer.phase === 'paused' || w.timer.phase === 'running') return null
  if (
    !w.tasks.some((t) => !t.done && !t.mutedInFamily) &&
    !delays.length &&
    !idle.length
  )
    return null
  function begin() {
    if (!t) return
    const current = useWorkspace.getState().data
    if (
      !current.tasks.includes(t.task) ||
      ['running', 'paused'].includes(current.timer.phase)
    )
      return notify('任务或专注状态已变更，请重新选择。')
    toggleFocus(t.task.source, t.task.id, t.duration)
  }
  return (
    <section className="moment" aria-label="按空档推荐">
      <div className="momentRail">
        <b>
          <Icon name="clock" />
          空档
        </b>
        {[5, 15, 30, 60].map((n) => (
          <button
            key={n}
            aria-label={'空档 ' + n + ' 分钟'}
            aria-pressed={budget === n}
            onClick={() => {
              pick(budget === n ? 0 : n)
              change(0)
            }}
          >
            {n}
          </button>
        ))}
        <small>分钟</small>
      </div>
      {!!budget && (
        <div className="momentPick" aria-live="polite">
          {t ? (
            <>
              <small>
                {t.reason} · {sourceName(w, t.task.source)} ·{' '}
                {t.estimate
                  ? '预计 ' + t.estimate + ' 分钟'
                  : '未估时，先做 5 分钟'}
              </small>
              <button
                className="link"
                onClick={() => ui({ dialog: { kind: 'task', id: t.task.id } })}
              >
                {t.task.title}
              </button>
              <div className="momentActions">
                <button className="primary" onClick={begin}>
                  开始 {t.duration} 分钟
                </button>
                {rows.length > 1 && (
                  <button className="link" onClick={() => change(at + 1)}>
                    换一个
                  </button>
                )}
              </div>
            </>
          ) : (
            <>
              <p>这段空档没有合适的任务。</p>
              <button className="link blue" onClick={() => openPractice()}>
                学一道题 · 约 1 分钟
              </button>
            </>
          )}
        </div>
      )}
      {!!(idle.length + delays.length) && (
        <>
          <button
            className="hintToggle"
            aria-expanded={more}
            onClick={() => expand(!more)}
          >
            <span>
              {[
                delays.length ? '反复顺延 ' + delays.length + ' 项' : '',
                idle.length ? '待回看 ' + idle.length + ' 个项目' : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
            <Icon name="chev" />
          </button>
          {more && (
            <>
              {delays.map(({ task, count }) => (
                <section key={task.id} className="momentHint">
                  <button
                    className="link"
                    onClick={() =>
                      ui({ dialog: { kind: 'task', id: task.id } })
                    }
                  >
                    {task.title}
                  </button>
                  <small>
                    已连续顺延 {count} 次，先找一个 5 分钟能做的步骤。
                  </small>
                  <button
                    className="link blue"
                    onClick={() =>
                      ui({ dialog: { kind: 'task', id: task.id, split: true } })
                    }
                  >
                    AI 拆小步
                  </button>
                </section>
              ))}
              {idle.map(({ p, days }) => (
                <StaleItem key={p.id} p={p} days={days} />
              ))}
            </>
          )}
        </>
      )}
    </section>
  )
}
