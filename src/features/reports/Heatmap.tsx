import { useEffect, useMemo, useState } from 'react'
import { activity, type Activity } from '../../domain/moment'
import { useWorkspace, ui, openPractice } from '../../store/workspace'
import { dateKey, duration } from '../../domain/dates'
import { Panel } from '../../components/Common'

const filters = { focus: '专注', tasks: '任务', learn: '练习' } as const
type Metric = keyof typeof filters
const amount = (a: Activity, what: Metric) =>
  what === 'focus'
    ? a.focus
    : what === 'learn'
      ? a.practice
      : a.work + a.life + a.study
function level(n: number, what: Metric) {
  if (!n) return 0
  return (what === 'focus' ? [15, 45, 90] : [2, 4, 7]).reduce(
    (score, x) => score + Number(n >= x),
    1,
  )
}
function label(row: Activity, what: Metric) {
  const value = amount(row, what)
  return what === 'focus'
    ? duration(value)
    : value + (what === 'learn' ? ' 次' : ' 项')
}
export function Heatmap() {
  const w = useWorkspace((s) => s.data)
  const [now, tick] = useState(() => Date.now())
  const [by, change] = useState<Metric>('focus')
  const [selected, choose] = useState('')
  const rows = useMemo(() => activity(w, now, 16), [w, now])
  const hit = rows.find((r) => r.date === selected) || rows.at(-1)!
  const active = rows.filter((d) => amount(d, by) > 0)
  const total = active.reduce((sum, r) => sum + amount(r, by), 0)
  const done = w.tasks.filter((t) => t.done && t.completedOn === hit.date)
  const labels = ['一', '', '三', '', '五', '', '日']
  const study = Object.values(w.practice || {}).flatMap((x) =>
    x.kind === 'attempt' && x.date === hit.date ? [x] : [],
  )
  useEffect(() => {
    const id = setInterval(() => tick(Date.now()), 60000)
    return () => clearInterval(id)
  }, [])
  return (
    <Panel
      title="投入热力图"
      className="heatmap"
      action={
        <div className="seg">
          {(Object.keys(filters) as Metric[]).map((m) => (
            <button
              key={m}
              aria-pressed={m === by}
              className={m === by ? 'selected' : ''}
              onClick={() => change(m)}
            >
              {filters[m]}
            </button>
          ))}
        </div>
      }
    >
      <div className="heatLayout">
        <section>
          <div className="heatTotals">
            <strong>
              {by === 'focus'
                ? duration(total)
                : total + (by === 'learn' ? ' 次练习' : ' 项完成')}
            </strong>
            <small>近 16 周 · {active.length} 天有记录</small>
          </div>
          <div className="heatAxis">
            <div className="heatMonths">
              {rows.map((r, i) =>
                (!i && rows[7]?.date.slice(5, 7) === r.date.slice(5, 7)) ||
                (i % 7 === 0 && r.date.slice(8) <= '07') ? (
                  <span style={{ gridColumn: 1 + i / 7 }} key={r.date}>
                    {Number(r.date.slice(5, 7))}月
                  </span>
                ) : null,
              )}
            </div>
            <div className="heatDays">
              {labels.map((day, i) => (
                <small key={i}>{day}</small>
              ))}
            </div>
            <div className="heatGrid" aria-label={filters[by] + '记录'}>
              {rows.map((r) => {
                const tip = r.date + ' · ' + filters[by] + ' ' + label(r, by)
                return (
                  <button
                    key={r.date}
                    title={tip}
                    aria-label={tip}
                    aria-pressed={r === hit}
                    data-shade={level(amount(r, by), by)}
                    onClick={() => choose(r.date)}
                  />
                )
              })}
            </div>
          </div>
          <div className="heatLegend">
            <small>少</small>
            {[0, 1, 2, 3, 4].map((n) => (
              <i key={n} data-shade={n} />
            ))}
            <small>多</small>
          </div>
        </section>
        <section className="heatDetail">
          <header>
            <b>{hit.date}</b>
            {hit.date !== dateKey(new Date(now)) && (
              <button className="link blue" onClick={() => choose('')}>
                回到今天
              </button>
            )}
          </header>
          <div className="heatStats">
            <span>
              <b>{duration(hit.focus)}</b>专注
            </span>
            <span>
              <b>{hit.work + hit.study + hit.life}</b>完成任务
            </span>
            <span>
              <b>{hit.practice}</b>练习
            </span>
          </div>
          {!!hit.extra && (
            <small>另有补记 {duration(hit.extra)}，与专注分开统计。</small>
          )}
          {done.length > 0 && (
            <div className="heatList">
              {done.map((t) => (
                <button
                  key={t.id}
                  className="link"
                  onClick={() => ui({ dialog: { kind: 'task', id: t.id } })}
                  disabled={w.projects.some(
                    (p) => p.id === t.source && p.archived,
                  )}
                >
                  <i>✓</i>
                  {t.title}
                </button>
              ))}
            </div>
          )}
          {!!study.length && (
            <small>
              再练一次 {study.filter((t) => t.result === 'again').length} 次 ·
              自评记得或轻松{' '}
              {
                study.filter((t) => t.result === 'good' || t.result === 'easy')
                  .length
              }{' '}
              次
            </small>
          )}
          {!hit.total && !hit.focus && !hit.extra && <p>当天没有记录。</p>}
          <button className="link blue" onClick={() => openPractice()}>
            只答一道 · 约 1 分钟 →
          </button>
        </section>
      </div>
    </Panel>
  )
}
