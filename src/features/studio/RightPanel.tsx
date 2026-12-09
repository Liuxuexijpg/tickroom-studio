import { useState } from 'react'
import {
  useUI,
  useWorkspace,
  ui,
  update,
  toggleTask,
  toggleFocus,
  navigate,
  notify,
} from '../../store/workspace'
import {
  active,
  nextTask,
  sourceName,
  sources,
  taskOrder,
  projectOrder,
  deliveries,
} from '../../domain/selectors'
import { dateKey, dueLabel, duration, weekNo, dayGap } from '../../domain/dates'
import { minutesFor, rounds } from '../../domain/focus'
import { statusLabels, rooms, emptyReview, type Area } from '../../domain/model'
import { Schedule, TaskCheck } from '../work/WorkPages'
import { Action } from '../../components/Common'
import { draftReview } from '../reports/reports'
import { areaTimes } from './FloorPlan'
export function RightPanel({ now }: { now: number }) {
  const w = useWorkspace((s) => s.data),
    mode = useUI((s) => s.mode),
    [area, setArea] = useState('all'),
    [expanded, setExpanded] = useState(false),
    ps = active(w),
    d = new Date(now),
    day = dateKey(d),
    p = ps.sort(projectOrder).find((p) => p.block),
    next = p && nextTask(w, p),
    tasks = w.tasks
      .filter(
        (t) =>
          !t.done &&
          !w.projects.find((p) => p.id === t.source)?.archived &&
          (area === 'all' || t.area === area),
      )
      .sort(taskOrder),
    minutes = Math.round(
      sources(w).reduce((sum, p) => sum + minutesFor(w, p.id, false, now), 0),
    ),
    rv = w.drafts[day] || emptyReview()
  const stats = (
    <div className="stats">
      {[
        [
          <>
            {
              w.tasks.filter(
                (t) => t.done && (t.completedOn || w.seedDay) === day,
              ).length
            }
            <em>/{w.tasks.length}</em>
          </>,
          '今日完成',
        ],
        [
          <>
            {Math.floor(minutes / 60)}
            <em>h</em> {minutes % 60}
            <em>m</em>
          </>,
          '专注时长',
        ],
        [String(rounds(w, now)).padStart(2, '0'), '番茄轮数'],
      ].map(([n, label]) => (
        <div key={String(label)}>
          <b>{n}</b>
          <small>{label}</small>
        </div>
      ))}
    </div>
  )
  if (mode === 'week') {
    const least = [...ps].sort(
        (a, b) => minutesFor(w, a.id, true) - minutesFor(w, b.id, true),
      )[0],
      all = [...ps, ...w.topics].sort(
        (a, b) => minutesFor(w, a.id, true) - minutesFor(w, b.id, true),
      ),
      chart = (pairs: [string, number, string][]) =>
        pairs.map(([n, v, c]) => (
          <div className="barRow" key={n}>
            <span>
              {n}
              <b>{duration(v)}</b>
            </span>
            <i>
              <b
                style={{
                  width:
                    (100 * v) / Math.max(1, ...pairs.map((x) => x[1])) + '%',
                  background: c,
                }}
              />
            </i>
          </div>
        ))
    return (
      <>
        <h2>本周概览</h2>
        <h3>分区投入</h3>
        {chart(
          Object.entries(areaTimes(w)).map(([k, v]) => [
            rooms[k as Area],
            v,
            '#5a86c6',
          ]),
        )}
        <h3>项目与课题</h3>
        {chart(all.map((p) => [p.name, minutesFor(w, p.id, true), p.color]))}
        <h3>风险预警</h3>
        {ps
          .filter((p) => p.block)
          .map((p) => (
            <p className="risk" key={p.id}>
              {p.name} · {p.block}
            </p>
          ))}
        {deliveries(w)
          .filter((p) => dayGap(p.due) <= 3)
          .map((p) => (
            <p key={p.key}>
              {p.delivery} · {dueLabel(p.due)}
            </p>
          ))}
        {least && (
          <div className="card">
            <p>
              {least.name} 本周投入最少，{' '}
              {duration(minutesFor(w, least.id, true))}
            </p>
            <Action click={() => toggleFocus(least.id)}>来一轮专注</Action>
          </div>
        )}
        <button
          className="primary"
          onClick={() => ui({ dialog: { kind: 'report', type: 'weekly' } })}
        >
          生成周报
        </button>
      </>
    )
  }
  if (mode === 'night')
    return (
      <>
        <h2>晚间复盘</h2>
        {stats}
        <section className="card">
          <h3>今日沉淀</h3>
          {(['best', 'stuck', 'next'] as const).map((k, i) => (
            <label key={k}>
              {['今天最有进展的事', '遇到的卡点', '明天第一步'][i]}
              <textarea
                value={rv[k]}
                onChange={(e) =>
                  update((w) => ({
                    ...w,
                    drafts: {
                      ...w.drafts,
                      [day]: { ...rv, [k]: e.target.value },
                    },
                  }))
                }
              />
            </label>
          ))}
          <div className="actions">
            <button
              onClick={() =>
                update((w) => ({
                  ...w,
                  drafts: { ...w.drafts, [day]: draftReview(w) },
                }))
              }
            >
              起草
            </button>
            <button
              onClick={() => {
                if (!Object.values(rv).some((t) => t.trim()))
                  return notify('先写下一条复盘内容')
                update((w) => ({
                  ...w,
                  reviews: { ...w.reviews, [day]: rv },
                  notes: {
                    ...w.notes,
                    ['复盘 ' + day]:
                      '# ' +
                      day +
                      '\n\n' +
                      ['进展', '卡点', '明天第一步']
                        .map((n, i) => '## ' + n + '\n' + Object.values(rv)[i])
                        .join('\n\n'),
                  },
                }))
                notify('已存入笔记和复盘档案')
              }}
            >
              存入笔记
            </button>
            <button
              className="primary"
              onClick={() => ui({ dialog: { kind: 'report', type: 'daily' } })}
            >
              生成日报
            </button>
          </div>
        </section>
        <h3>生活小事</h3>
        {w.tasks
          .filter((t) => t.area === 'life')
          .map((t) => (
            <TaskCheck key={t.id} t={t} />
          ))}
      </>
    )
  return (
    <>
      <header className="dayHead">
        <small>今天</small>
        <h2>
          {d.getMonth() + 1}月{d.getDate()}日 星期{'日一二三四五六'[d.getDay()]}
        </h2>
        <p>
          {d.getFullYear()} 年第 {weekNo(d)} 周 · {ps.length} 个在办项目
        </p>
      </header>
      {stats}
      {p && (
        <section className="homeAlert">
          <div>
            <b className="badge red">优先解阻</b>
            <Action
              icon="chev"
              click={() => ui({ drawer: { kind: 'project', id: p.id } })}
            >
              详情
            </Action>
          </div>
          <strong>{p.name}</strong>
          <p>{p.block}</p>
          {next && (
            <Action click={() => ui({ dialog: { kind: 'task', id: next.id } })}>
              下一步 · {next.title}
            </Action>
          )}
        </section>
      )}
      <div className="subhead">
        <h3>待办任务</h3>
        <Action click={() => navigate('today')}>任务清单</Action>
      </div>
      <div className="seg filter">
        {[
          ['all', '全部'],
          ['work', '工作'],
          ['study', '学习'],
          ['life', '生活'],
        ].map(([k, n]) => (
          <button
            key={k}
            className={area === k ? 'on' : ''}
            onClick={() => {
              setArea(k)
              setExpanded(false)
            }}
          >
            {n}
          </button>
        ))}
      </div>
      {tasks.slice(0, expanded ? undefined : 4).map((t) => (
        <div className="homeTask" key={t.id}>
          <input
            type="checkbox"
            checked={false}
            aria-label={'完成 ' + t.title}
            onChange={() => toggleTask(t.id)}
          />
          <button onClick={() => ui({ dialog: { kind: 'task', id: t.id } })}>
            <strong>{t.title}</strong>
            <small>
              {sourceName(w, t.source)} · {statusLabels[t.status]}
            </small>
          </button>
          <small className={t.priority === 'high' ? 'badge red' : ''}>
            {dueLabel(t.due)}
          </small>
        </div>
      ))}
      {!tasks.length && <p className="empty">这个分类已清空。</p>}
      {tasks.length > 4 && (
        <button className="more" onClick={() => setExpanded(!expanded)}>
          {expanded ? '收起' : '查看全部 ' + tasks.length + ' 项'}
        </button>
      )}
      <div className="subhead">
        <h3>今日日程</h3>
        <small>4 项</small>
      </div>
      <Schedule />
    </>
  )
}
