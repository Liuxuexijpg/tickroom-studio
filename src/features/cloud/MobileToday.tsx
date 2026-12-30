import { EndDay } from '../studio/RightPanel'
import { DayMenu } from '../worklog/DayDesk'
import { Moment } from '../studio/Moment'
import { PracticeLead } from '../study/practice/PracticeLead'
import { DigestToday } from '../study/digest/DigestToday'
import { InsightReminder } from '../notes/Insights'
import { DayGuide } from '../work/ProjectBrief'
import { useLayoutEffect, useState } from 'react'
import { Icon } from '../../components/Icon'
import {
  agendaEntries,
  agendaCompletions,
  agendaOrder,
  effectiveDate,
  onCalendar,
  type Entry,
} from '../../domain/agenda'
import { dateKey, offsetDate, weekStart } from '../../domain/dates'
import { useUI, useWorkspace, navigate, ui } from '../../store/workspace'
import { AgendaRow } from '../agenda/AgendaPage'
import type { Page } from '../../domain/model'

export function MobileTabs() {
  const page = useUI((s) => s.page)
  const choice = useUI((s) => s.quickContext)
  const scope = choice?.page === page ? choice : undefined
  function tab(id: Page, icon: string, title: string) {
    return (
      <button
        aria-current={page === id ? 'page' : undefined}
        onClick={() => navigate(id)}
      >
        <Icon name={icon} />
        {title}
      </button>
    )
  }
  return (
    <nav className="mobileDock" aria-label="手机快捷导航">
      {tab('studio', 'home', '今天')}
      {tab('agenda', 'calendar', '日程')}
      <button
        className="quickAdd"
        aria-label="快速添加任务"
        onClick={() =>
          ui({
            dialog: {
              kind: 'task',
              due: scope?.due || dateKey(),
              source: scope?.source,
              quick: true,
            },
          })
        }
      >
        <Icon name="plus" />
      </button>
      {tab('projects', 'folder', '项目')}
      {tab('settings', 'settings', '我的')}
    </nav>
  )
}

export function MobileToday({ now }: { now: number }) {
  const workspace = useWorkspace((s) => s.data)
  const date = new Date(now),
    today = dateKey(date)
  const [choice, choose] = useState('')
  const days = Array.from({ length: 7 }, (_, i) =>
    offsetDate(i, weekStart(date)),
  )
  const selected = days.includes(choice) ? choice : today
  const picked = new Date(selected + 'T12:00:00')
  const finishFirst =
    date.getHours() >= 16 ||
    !!workspace.reportDrafts?.[today + ' · 日报 · 工作版']
  useLayoutEffect(() => {
    ui({ quickContext: { page: 'studio', due: selected } })
    return () => {
      ui({ quickContext: undefined })
    }
  }, [selected])
  const rows = agendaEntries(workspace).sort(agendaOrder('smart', today))
  const week = onCalendar(rows, days)
  const priorities = (week.get(selected) || []).sort(
    agendaOrder('smart', selected),
  )
  const late = rows.filter((r) => r.due && effectiveDate(r.due) < today)
  const upcoming = rows.filter(
    (r) =>
      r.task?.plannedFor !== today &&
      r.followUp !== today &&
      (!r.due || effectiveDate(r.due) > today),
  )
  const [showDone, setShowDone] = useState(false)
  const completions = agendaCompletions(workspace)
  const finished = completions.filter((r) => r.due === selected)
  const done = finished.length
  const when =
    selected === today
      ? '今天'
      : Number(selected.slice(5, 7)) + '月' + Number(selected.slice(-2)) + '日'
  function section(title: string, items: Entry[], limit = 5) {
    return (
      <section className="todayGroup">
        <div>
          <h2>
            {title} <span>{items.length}</span>
          </h2>
          {items === priorities ? (
            <button
              className="link"
              onClick={() =>
                ui({ dialog: { kind: 'task', due: selected, quick: true } })
              }
            >
              <Icon name="plus" />
              添加
            </button>
          ) : (
            <button className="link" onClick={() => navigate('agenda')}>
              全部 <Icon name="chev" />
            </button>
          )}
        </div>
        {items.length ? (
          <ul>
            {items.slice(0, limit).map((row) => (
              <AgendaRow key={row.key} row={row} today={today} />
            ))}
          </ul>
        ) : (
          <button
            className="emptyDay"
            onClick={() =>
              ui({ dialog: { kind: 'task', due: selected, quick: true } })
            }
          >
            <span>
              <Icon name="calendar" />
            </span>
            <b>{done ? '这一天的安排已完成' : '这一天还没有安排'}</b>
            <small>点此添加一项任务</small>
          </button>
        )}
      </section>
    )
  }
  return (
    <div className="phoneToday">
      <header>
        <div>
          <small>
            {picked.getFullYear()} 年 · {picked.getMonth() + 1} 月{' '}
            {picked.getDate()} 日　星期{'日一二三四五六'[picked.getDay()]}
          </small>
          <h1>{selected === today ? '今天' : '当日'}的安排</h1>
        </div>
        <button
          type="button"
          className="phoneDone"
          aria-expanded={showDone}
          onClick={() => setShowDone(!showDone)}
        >
          <Icon name="check" />
          已完成 {done} <Icon name="chev" />
        </button>
      </header>
      <div className="phoneWeek">
        {days.map((d, i) => (
          <button
            key={d}
            aria-label={d}
            aria-pressed={d === selected}
            onClick={() => choose(d)}
            className={d === today ? 'isToday' : ''}
          >
            <small>{'一二三四五六日'[i]}</small>
            <strong>{Number(d.slice(-2))}</strong>
            <i
              className={
                week.get(d)?.length || completions.some((r) => r.due === d)
                  ? 'marked'
                  : ''
              }
            />
          </button>
        ))}
      </div>
      {showDone &&
        (done ? (
          section(when + '完成', finished, done)
        ) : (
          <p className="phoneDoneEmpty">这天还没有完成记录</p>
        ))}
      {selected === today && <DayMenu phone />}
      {selected === today && <PracticeLead today={today} />}
      {selected === today && <Moment now={now} />}
      {selected === today && <DayGuide today={today} />}
      {selected === today && <InsightReminder today={today} quickPlan />}
      {selected === today && finishFirst && <EndDay now={now} />}
      {selected === today && late.length > 0 && section('已逾期', late, 3)}
      {section(
        selected === today ? '今日待办' : '当日待办',
        priorities,
        priorities.length,
      )}
      {selected === today && !finishFirst && <EndDay now={now} />}
      {selected === today && <DigestToday />}
      {selected === today &&
        upcoming.length > 0 &&
        section('接下来', upcoming, 4)}
      {rows.length === 0 && done === 0 && (
        <button className="phoneMigrate" onClick={() => navigate('settings')}>
          <Icon name="archive" />
          已有电脑数据？从备份导入 <Icon name="chev" />
        </button>
      )}
    </div>
  )
}
