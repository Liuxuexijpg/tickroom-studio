import { nextNoteName } from '../../domain/knowledge'
import { DayMenu } from '../worklog/DayDesk'
import { FocusHints } from '../worklog/Continuity'
import { useState } from 'react'
import { same } from '../../domain/cloud'
import { Moment } from './Moment'
import { PracticeLead } from '../study/practice/PracticeLead'
import { DigestToday } from '../study/digest/DigestToday'
import { InsightReminder } from '../notes/Insights'
import { DayGuide } from '../work/ProjectBrief'
import { TodayAgenda } from './TodayAgenda'
import { Icon } from '../../components/Icon'
import {
  useUI,
  useWorkspace,
  ui,
  update,
  confirmWrite,
  toggleFocus,
  notify,
  navigate,
  openDelivery,
} from '../../store/workspace'
import { active, projectOrder, deliveries } from '../../domain/selectors'
import { dateKey, dueLabel, duration, weekNo, dayGap } from '../../domain/dates'
import { minutesFor, rounds, areaTimes } from '../../domain/focus'
import { rooms, emptyReview, type Area } from '../../domain/model'
import { TaskCheck } from '../work/WorkPages'
import { Action } from '../../components/Common'
import { draftReview } from '../reports/reports'
import { openLocal } from '../../domain/desktop'
export function EndDay({ now }: { now: number }) {
  const day = dateKey(new Date(now)),
    w = useWorkspace((s) => s.data),
    preview = useWorkspace((s) => !!s.preview)
  const reportKey = day + ' · 日报 · 工作版'
  const hasDraft = !!w.reportDrafts?.[reportKey]
  const saved = Object.keys(w.reports).some(
    (k) => k.startsWith(reportKey) || k.startsWith(day + ' · 工作日报'),
  )
  const local = window.tickroom,
    bridge = window.tickroomInbox
  const work = !preview && !!(local || bridge?.open)
  const entries = w.tasks.filter(
    (t) =>
      t.area === 'work' &&
      (t.completedOn === day || t.workLog?.some((l) => l.day === day)),
  ).length
  return (
    <>
      <div className="endDay">
        <span>
          <b>
            {hasDraft
              ? '继续收工'
              : saved
                ? '已存日报'
                : new Date(now).getHours() >= 17
                  ? '准备收工'
                  : '今日进展'}
          </b>
          <small>
            {entries ? entries + ' 件工作有记录' : '还没有工作记录'}
          </small>
        </span>
        <button
          className="link"
          onClick={() => ui({ dialog: { kind: 'extraWork' } })}
        >
          补记
        </button>
        {work && (
          <button
            className="link"
            onClick={() =>
              local
                ? ui({ dialog: { kind: 'workCapture' } })
                : void openLocal('workCapture')
            }
          >
            整理会话
          </button>
        )}
        <button
          className="link blue"
          onClick={() => ui({ dialog: { kind: 'report', type: 'daily' } })}
        >
          {hasDraft ? '继续写' : saved ? '更新日报' : '写日报'}
        </button>
      </div>
      <FocusHints day={day} />
    </>
  )
}
export function RightPanel({ now }: { now: number }) {
  const [savingReview, setSavingReview] = useState(false)
  const w = useWorkspace((s) => s.data),
    mode = useUI((s) => s.mode),
    ps = active(w),
    d = new Date(now),
    day = dateKey(d),
    blocked = ps.sort(projectOrder).filter((p) => p.block),
    minutes = Math.round(
      Object.values(areaTimes(w, false, now)).reduce((a, b) => a + b, 0),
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
        [rounds(w, now), '番茄轮数'],
      ].map(([n, label]) => (
        <div key={String(label)}>
          <b>{n}</b>
          <small>{label}</small>
        </div>
      ))}
    </div>
  )
  if (mode === 'week') {
    const least = [...ps]
        .filter((p) => !p.block)
        .sort(
          (a, b) => minutesFor(w, a.id, true) - minutesFor(w, b.id, true),
        )[0],
      all = [...ps, ...w.topics].sort(
        (a, b) => minutesFor(w, a.id, true) - minutesFor(w, b.id, true),
      ),
      chart = (pairs: [string, number, string][]) =>
        pairs.map(([n, v, c], i) => (
          <div className="barRow" key={i}>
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
        {!blocked.length && !deliveries(w).some((d) => dayGap(d.due) <= 3) && (
          <p className="help">没有阻塞或三天内待交付的项目。</p>
        )}
        {ps
          .filter((p) => p.block)
          .map((p) => (
            <button
              className="risk full"
              key={p.id}
              onClick={() => ui({ drawer: { kind: 'project', id: p.id } })}
            >
              {p.name} · {p.block}
            </button>
          ))}
        {deliveries(w)
          .filter((p) => dayGap(p.due) <= 3)
          .map((p) => (
            <button
              className="eventRow"
              key={p.key}
              onClick={() => openDelivery(p)}
            >
              <span>
                {p.delivery} · {p.name}
              </span>{' '}
              <time>{dueLabel(p.due)}</time>
            </button>
          ))}
        {least && (
          <div className="card">
            <p>
              {least.name} 在可推进项目中本周投入最少，{' '}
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
              disabled={savingReview}
              onClick={async () => {
                if (!Object.values(rv).some((t) => t.trim()))
                  return notify('先写下一条复盘内容')
                let key = '复盘 ' + day
                const body = [
                  '# ' + day,
                  '## 进展\n' + rv.best,
                  '## 卡点\n' + rv.stuck,
                  '## 明天第一步\n' + rv.next,
                ].join('\n\n')
                setSavingReview(true)
                try {
                  update((w) => {
                    key = nextNoteName(w, '复盘 ' + day, body)
                    return {
                      ...w,
                      reviews: { ...w.reviews, [day]: rv },
                      notes: { ...w.notes, [key]: body },
                    }
                  })
                  await confirmWrite(
                    (w) => w.notes[key] === body && same(w.reviews[day], rv),
                  )
                  notify('已存入笔记「' + key + '」和复盘档案')
                } catch (error) {
                  notify(
                    error instanceof Error
                      ? error.message
                      : '复盘尚未确认保存，请保留页面后重试。',
                  )
                } finally {
                  setSavingReview(false)
                }
              }}
            >
              {savingReview ? '正在保存复盘…' : '存入笔记'}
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
          .filter(
            (t) => t.area === 'life' && (!t.done || t.completedOn === day),
          )
          .map((t) => (
            <TaskCheck key={t.id} t={t} />
          ))}
      </>
    )
  return (
    <>
      <header className="dayHead">
        <h2>
          {d.getMonth() + 1}月{d.getDate()}日 星期{'日一二三四五六'[d.getDay()]}
        </h2>
        <p>
          第 {weekNo(d)} 周 · {ps.length} 个在办项目
        </p>
      </header>
      {stats}
      <DayMenu />
      <PracticeLead today={day} />
      <Moment now={now} />
      <DayGuide today={day} />
      <EndDay now={now} />
      <InsightReminder today={day} />
      <DigestToday />
      <TodayAgenda day={day} />
    </>
  )
}
