import { useMemo, useState, useEffect, useRef } from 'react'
import { Icon } from '../../../components/Icon'
import { dateKey, offsetDate, clock } from '../../../domain/dates'
import {
  courseNames,
  preferredCourse,
  trackNames,
  practiceStats,
  nextLesson,
  type StudyStats,
  type Course,
} from '../../../domain/practice'
import {
  navigate,
  ui,
  useUI,
  useWorkspace,
  notify,
} from '../../../store/workspace'
import { Question } from './Question'
import { Material } from './Coach'
import { LessonShelf, StudyLog, StudyPrefs } from './StudyLog'
import '../../../styles/practice.css'

type View = 'now' | 'book' | 'journal' | 'prefs' | 'make' | 'finish'
type Filter = 'wrong' | 'due' | 'all' | 'star'

function SmallSteps() {
  return (
    <svg className="practiceArt" viewBox="0 0 132 90" aria-hidden="true">
      <circle cx="93" cy="34" r="26" fill="#fed68c" />
      <path fill="#778be9" d="M15 69 40 42Q51 31 61 43L91 74 16 78Z" />
      <path fill="#a6b7ff" d="M36 77 81 31Q87 24 93 31L131 77Z" />
      <path d="M82 31 87 40 95 37 101 41 91 28Q87 25 82 31Z" fill="#fff" />
      <path fill="#e1e9ff" d="M6 75 Q49 60 73 70T130 72V84H6Z" />
      <g
        stroke="#283d84"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path
          fill="#fff"
          d="M9 51Q26 47 48 57Q65 46 84 48V77Q65 73 48 82Q27 73 9 80Z"
        />
        <path
          d="M14 45Q31 39 48 54Q61 41 80 41V70Q62 69 48 79Q29 68 14 72Z"
          fill="#fff"
        />
        <path
          d="M48 54V78M22 52Q30 51 40 57M22 59Q30 58 37 62M56 56Q63 51 73 50M56 62Q62 58 68 58"
          fill="none"
        />
        <path fill="#ffab7b" d="M61 46V24L66 29 73 22 78 26 71 34 77 38Z" />
      </g>
      <path
        d="M28 11V23M22 17H34M119 14V22M115 18H123"
        stroke="#fff"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </svg>
  )
}
function Week({ stats }: { stats: StudyStats }) {
  const days = Array.from({ length: 7 }, (_, i) => offsetDate(i - 6))
  const n = days.filter((d) => stats.days.has(d)).length
  return (
    <div className="practiceWeek">
      <SmallSteps />
      <div>
        <span>最近 7 天</span>
        <p>
          <b>{n}</b> 天学过
        </p>
      </div>
      <div className="practiceDays">
        {days.map((d, i) => (
          <span
            key={d}
            title={d + (stats.days.has(d) ? ' 已练习' : '')}
            aria-label={d + (stats.days.has(d) ? ' 已练习' : ' 未练习')}
          >
            <i className={stats.days.has(d) ? 'learned' : ''}>
              {stats.days.has(d) ? <Icon name="check" /> : ''}
            </i>
            {i === 6
              ? '今'
              : '日一二三四五六'[new Date(d + 'T12:00:00').getDay()]}
          </span>
        ))}
      </div>
    </div>
  )
}
function OptionalTimer({ stop }: { stop: () => void }) {
  const [end, until] = useState(0)
  const [now, tick] = useState(Date.now)
  const remaining = Math.ceil((end - now) / 1000)
  useEffect(() => {
    if (!end) return
    const id = setInterval(() => {
      tick(Date.now())
      if (Date.now() >= end) clearInterval(id)
    }, 500)
    return () => clearInterval(id)
  }, [end])
  return (
    <div className="practiceTimer">
      {end ? (
        <>
          <small>
            {remaining > 0
              ? '还剩 ' + clock(remaining)
              : '时间到，随时可以停。'}
          </small>
          <button className="link" onClick={() => until(0)}>
            取消计时
          </button>
          {remaining <= 0 && <button onClick={stop}>收工</button>}
        </>
      ) : (
        <>
          <small>想多练一会儿？</small>
          {[5, 15].map((n) => (
            <button
              key={n}
              onClick={() => {
                tick(Date.now())
                until(Date.now() + 60000 * n)
              }}
            >
              {n} 分钟
            </button>
          ))}
        </>
      )}
    </div>
  )
}

export function PracticePage() {
  const j = useWorkspace((s) => s.data.practice)
  const day = dateKey()
  const stats = useMemo(() => practiceStats(j, day), [j, day])
  const [source, clearSource] = useState(useUI.getState().studyMaterial)
  const [answer, showAnswer] = useState<string>()
  const [round, advance] = useState(0)
  const [filter, chooseFilter] = useState<Filter>('all')
  const [view, viewAs] = useState<View>(() =>
    source ? 'make' : stats.todayDone ? 'finish' : 'now',
  )
  const [pick, pickNew] = useState(() => nextLesson(stats)?.id)
  const [skips, skip] = useState<string[]>([])
  const start = useRef<HTMLDivElement>(null)
  const entry = answer ? j?.[answer] : undefined
  const lesson = stats.active.find((l) => l.id === pick) || nextLesson(stats)
  const course = lesson?.course || preferredCourse(stats)
  const today = stats.history.filter(([, a]) => a.date === day)
  const count = stats.active.filter((l) =>
    ['again', 'hard'].includes(stats.latest.get(l.id)?.result || ''),
  ).length
  useEffect(() => {
    ui({ studyMaterial: undefined })
  }, [])
  function see(mode: View, f: Filter = 'all') {
    if (view === 'make' && mode !== 'make') clearSource(undefined)
    chooseFilter(f)
    viewAs(mode)
    start.current?.scrollIntoView({ block: 'nearest' })
    const scroller = start.current?.closest('.scroll')
    if (scroller) scroller.scrollTop = 0
  }
  function practice(id?: string, record?: string) {
    if (!id) return
    if (!stats.active.some((l) => l.id === id) && Object.hasOwn(j || {}, id)) {
      notify('请先在练习偏好中切换到对应方向。')
      return
    }
    pickNew(id)
    advance((n) => n + 1)
    showAnswer(record)
    see('now')
  }
  function next(subject?: Course, avoid = true) {
    const excluded = avoid && lesson ? [...skips, lesson.id] : []
    skip(excluded.length >= stats.active.length ? [] : excluded)
    practice(nextLesson(stats, subject, excluded)?.id)
  }
  const topics = (['pm', 'en', 'own'] as const).filter((c) =>
    stats.active.some((l) => l.course === c),
  )
  return (
    <div className="practicePage" ref={start}>
      <div className="practiceMain">
        {view === 'now' && lesson ? (
          <>
            <div className="microTop">
              <div className="microChoose">
                {topics.map((c) => (
                  <button
                    key={c}
                    aria-pressed={course === c}
                    onClick={() => course !== c && next(c, false)}
                  >
                    {courseNames[c]}
                  </button>
                ))}
              </div>
              <button
                className="link"
                onClick={() => see('prefs')}
                aria-label="练习偏好"
              >
                <Icon name="settings" />
                {course === 'en'
                  ? trackNames[stats.settings.track]
                  : '练习偏好'}
              </button>
            </div>
            <Question
              key={lesson.id + '-' + round}
              lesson={lesson}
              stats={stats}
              answered={
                entry?.kind === 'attempt' &&
                answer &&
                entry.lesson === lesson.id
                  ? [answer, entry]
                  : undefined
              }
              showAnswer={showAnswer}
              finish={() => see('finish')}
              change={() => next(course)}
              next={() => next()}
              onDrill={practice}
            />
            <OptionalTimer stop={() => see('finish')} />
          </>
        ) : view === 'make' ? (
          <Material source={source} onDrill={practice} />
        ) : view === 'prefs' ? (
          <StudyPrefs
            stats={stats}
            go={() => {
              const s = practiceStats(useWorkspace.getState().data.practice)
              const focus =
                s.settings.track !== stats.settings.track
                  ? 'en'
                  : preferredCourse(s)
              practice(
                (s.settings.track !== stats.settings.track &&
                s.settings.track !== 'common'
                  ? s.active.find((l) => l.track === s.settings.track)
                  : undefined
                )?.id || nextLesson(s, focus)?.id,
              )
            }}
          />
        ) : view === 'book' ? (
          <LessonShelf
            key={filter}
            stats={stats}
            start={filter}
            onDrill={practice}
          />
        ) : view === 'journal' ? (
          <StudyLog
            stats={stats}
            onDrill={practice}
            revisit={(key, id) => practice(id, key)}
          />
        ) : (
          <section className="practiceSurface practiceFinish">
            <span>
              <Icon name="check" />
            </span>
            <h2>{stats.todayDone ? '今天学过了，收工。' : '先歇一会儿'}</h2>
            {today[0] ? (
              <>
                <p>
                  今天练了 {today.length} 次。上一次学的是「{today[0][1].title}
                  」。
                </p>
                <p>
                  下次回顾在 {today[0][1].next.slice(5).replace('-', ' 月 ')}{' '}
                  日，回来接着练就好。
                </p>
              </>
            ) : (
              <p>不用补课，下次只答一道。</p>
            )}
            <div className="microActions">
              <button className="primary" onClick={() => navigate('studio')}>
                回工作室
              </button>
              <button onClick={() => next()}>
                {stats.todayDone ? '再来一道' : '答一道'}
              </button>
              {today[0] &&
                stats.active.some((l) => l.id === today[0][1].lesson) && (
                  <button
                    onClick={() => practice(today[0][1].lesson, today[0][0])}
                  >
                    回看上一题
                  </button>
                )}
            </div>
          </section>
        )}
      </div>
      <aside className="practiceRail" aria-label="学习工具">
        <Week stats={stats} />
        <div className="microNav">
          {view !== 'now' && (
            <button className="microStart" onClick={() => next()}>
              <Icon name="play" />
              <span>只答一道</span>
              <Icon name="chev" />
            </button>
          )}
          <button aria-pressed={view === 'make'} onClick={() => see('make')}>
            <Icon name="spark" />
            <span>AI 提炼材料</span>
            <Icon name="chev" />
          </button>
          <button
            aria-pressed={view === 'book' && filter === 'all'}
            onClick={() => see('book')}
          >
            <Icon name="book" />
            <span>全部练习</span>
            <b>{stats.active.length}</b>
          </button>
          <button
            aria-pressed={view === 'book' && filter === 'due'}
            onClick={() => see('book', 'due')}
          >
            <Icon name="calendar" />
            <span>到期复习</span>
            <b>{stats.due.length}</b>
          </button>
          <button
            aria-pressed={view === 'book' && filter === 'wrong'}
            onClick={() => see('book', 'wrong')}
          >
            <Icon name="target" />
            <span>错题与模糊</span>
            <b>{count}</b>
          </button>
          <button
            aria-pressed={view === 'journal'}
            onClick={() => see('journal')}
          >
            <Icon name="bars" />
            <span>学习足迹与复盘</span>
            <Icon name="chev" />
          </button>
          {view !== 'now' && (
            <button
              aria-pressed={view === 'prefs'}
              onClick={() => see('prefs')}
            >
              <Icon name="settings" />
              <span>练习偏好</span>
              <Icon name="chev" />
            </button>
          )}
        </div>
      </aside>
    </div>
  )
}
