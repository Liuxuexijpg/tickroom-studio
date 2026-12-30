import { useState } from 'react'
import { Icon } from '../../../components/Icon'
import { dateKey, offsetDate } from '../../../domain/dates'
import {
  courseNames,
  resultNames,
  practiceEntries,
  additions,
  importStudy,
  preferences,
  programNames,
  trackNames,
  enabled,
  type Journal,
  type StudyStats,
  type Settings,
  type Course,
} from '../../../domain/practice'
import { cloud } from '../../../store/cloud'
import { notify, useWorkspace } from '../../../store/workspace'
import { setItem, savePractice } from './journal'
import { Coach, CoachView } from './Coach'
import { AnswerNote } from './Question'

function LegacyImport() {
  const [rows, read] = useState<Journal>()
  const [error, warn] = useState('')
  const workspace = useWorkspace((s) => s.data)
  const fresh = rows ? additions(workspace, rows) : {}
  const count = Object.keys(fresh).length
  async function fileInput(file?: File) {
    read(undefined)
    warn('')
    if (!file) return
    try {
      if (file.size > 8 * 1024 * 1024)
        throw Error('这份备份超过 8 MB，请先精简备份。')
      read(importStudy(await file.text()))
    } catch (e) {
      warn(e instanceof Error ? e.message : '无法读取文件。')
    }
  }
  function keep() {
    if (!rows) return
    if (savePractice((j, w) => ({ ...j, ...additions(w, rows) }))) {
      read(undefined)
      notify('旧记录已加入学习足迹')
    }
  }
  return (
    <details className="microImport">
      <summary>导入旧版「小步学习」</summary>
      <p className="practiceCaption">
        在离线版设置中导出 JSON
        备份。旧作答、心得、收藏编号、自定计划和草稿会作为历史保留。新题库独立安排复习，旧题编号不会计为新题成绩。
      </p>
      <input
        aria-label="小步学习备份"
        type="file"
        accept="application/json,.json"
        onChange={(e) => {
          void fileInput(e.target.files?.[0])
          e.target.value = ''
        }}
      />
      {error && (
        <p className="red" role="alert">
          {error}
        </p>
      )}
      {rows && (
        <div>
          <p>
            新增 {count} 项，含 {practiceEntries(fresh, 'import').length} 条作答
            · 跳过已有 {Object.keys(rows).length - count} 项
          </p>
          <p className="practiceCaption">
            确认后写入
            {cloud ? '当前个人云账号，并同步到该账号的设备' : '本机工作区'}
            。保留同一题同一天的已有记录。
          </p>
          {practiceEntries(fresh, 'import')
            .slice(0, 5)
            .map(([k, v]) => (
              <p key={k}>
                {v.row.day} · {v.row.title}
              </p>
            ))}
          <div className="microActions">
            <button disabled={!count} className="primary" onClick={keep}>
              确认导入
            </button>
            <button onClick={() => read(undefined)}>取消</button>
          </div>
        </div>
      )}
    </details>
  )
}

export function StudyPrefs({
  stats,
  go,
}: {
  stats: StudyStats
  go: () => void
}) {
  const [p, edit] = useState(stats.settings)
  const old = useWorkspace((s) => s.data.practice?.settings)
  const [initial] = useState(old)
  const change = (values: Partial<Settings>) => edit({ ...p, ...values })
  return (
    <section className="practiceSurface studyPrefs">
      <h2>练习偏好</h2>
      <h3>雅思准备方向</h3>
      <div className="microTrack">
        {(['common', 'academic', 'general'] as const).map((t, i) => (
          <button
            key={t}
            aria-pressed={p.track === t}
            onClick={() => change({ track: t })}
          >
            <b>{trackNames[t]}</b>
            <span>
              {
                [
                  '还没定用途，先从听说开始',
                  '本科、研究生及部分职业注册',
                  '移民、部分工作或非学位培训',
                ][i]
              }
            </span>
          </button>
        ))}
      </div>
      <p className="practiceCaption">
        两类听说相同，阅读与写作不同。以学校、职业机构或签证要求为准。切换后保留历史，暂停另一方向的练习。
        <a
          href="https://ielts.org/take-a-test/test-types"
          target="_blank"
          rel="noreferrer"
        >
          查看官方说明
        </a>
      </p>
      <div className="microFields">
        <label>
          雅思目标分（选填）
          <select
            value={p.target}
            onChange={(e) => change({ target: e.target.value })}
          >
            <option value="">暂未决定</option>
            {Array.from({ length: 17 }, (_, i) => (
              <option key={i}>{String(1 + i * 0.5)}</option>
            ))}
          </select>
        </label>
        <label>
          首页优先推荐
          <select
            value={p.program}
            onChange={(e) =>
              change({ program: e.target.value as Settings['program'] })
            }
          >
            {Object.entries(programNames).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label>
        <input
          type="checkbox"
          checked={p.home}
          onChange={(e) => change({ home: e.target.checked })}
        />{' '}
        在工作室和手机首页显示「只答一道」
      </label>
      <div className="microActions">
        <button
          className="primary"
          onClick={() => {
            if (setItem('settings', p, initial)) go()
          }}
        >
          保存并开始
        </button>
      </div>
      <p className="practiceCaption">
        这里提供原创短练习，练习结果仅供自测。学习足迹保存在
        {cloud ? '当前个人云账号' : '当前工作区'}，可随工作区一起备份。
      </p>
      <LegacyImport />
    </section>
  )
}

export function LessonShelf({
  stats,
  onDrill,
  start,
}: {
  stats: StudyStats
  onDrill: (id: string) => void
  start: 'all' | 'due' | 'wrong' | 'star'
}) {
  const [filter, choose] = useState<string>(start)
  const [subject, focus] = useState('all')
  const [q, search] = useState('')
  const [removing, ask] = useState('')
  const j = useWorkspace((s) => s.data.practice)
  const list =
    filter === 'due'
      ? stats.due
      : filter === 'star'
        ? stats.active.filter((l) => j?.['star:' + l.id])
        : filter === 'wrong'
          ? stats.active.filter((l) =>
              ['again', 'hard'].includes(stats.latest.get(l.id)?.result || ''),
            )
          : stats.active
  const visible = list.filter(
    (l) =>
      (subject === 'all' || subject === l.course) &&
      [l.prompt, l.title, l.skill]
        .join(' ')
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
  )
  return (
    <section className="practiceSurface">
      <div className="practiceRow">
        <h2>练习册</h2>
        <small>{visible.length} 道可练</small>
      </div>
      <div className="microActions">
        {Object.entries({
          all: '全部',
          due: '今天可复习',
          wrong: '错题与模糊',
          star: '已收藏',
        }).map(([key, label]) => (
          <button
            key={key}
            aria-pressed={filter === key}
            onClick={() => choose(key)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="microFields">
        <input
          type="search"
          aria-label="查找题目"
          value={q}
          onChange={(e) => search(e.target.value)}
          placeholder="搜索题目、听力、计算…"
        />
        <select
          aria-label="筛选科目"
          value={subject}
          onChange={(e) => focus(e.target.value)}
        >
          <option value="all">全部科目</option>
          {Object.entries(courseNames).map(([k, v]) => (
            <option value={k} key={k}>
              {v}
            </option>
          ))}
        </select>
      </div>
      {!visible.length && (
        <p className="practiceCaption">
          {filter === 'due'
            ? '今天没有需要回顾的题，想学就选一道新题。'
            : '这个筛选下还没有题目。'}
        </p>
      )}
      {visible.map((l) => {
        const a = stats.latest.get(l.id)
        return (
          <div key={l.id} className="shelfEntry">
            <button onClick={() => onDrill(l.id)}>
              <span>
                <small>
                  {courseNames[l.course]} · {l.skill}
                  {l.track && ' · ' + trackNames[l.track]}
                </small>
                <strong>{l.origin ? l.prompt : l.title}</strong>
              </span>
              <small>
                {a
                  ? a.next <= dateKey()
                    ? '可复习'
                    : a.next.slice(5) + ' 再练'
                  : '新题'}
              </small>
              <Icon name="chev" />
            </button>
            {l.origin &&
              (removing === l.id ? (
                <div className="microActions">
                  <span>移除回忆卡，保留历史作答</span>
                  <button onClick={() => ask('')}>取消</button>
                  <button
                    className="red"
                    onClick={() =>
                      savePractice((next) => {
                        delete next[l.id]
                        delete next['star:' + l.id]
                        return next
                      })
                    }
                  >
                    确认移除
                  </button>
                </div>
              ) : (
                <button aria-label="移除回忆卡" onClick={() => ask(l.id)}>
                  <Icon name="trash" />
                </button>
              ))}
          </div>
        )
      })}
    </section>
  )
}

function LegacyHistory({ j }: { j?: Journal }) {
  const entries = Object.entries(j || {}).filter(
    ([, v]) => v.kind === 'import' || v.kind.startsWith('legacy'),
  )
  if (!entries.length) return null
  return (
    <details className="microImport">
      <summary>旧版小步学习 · {entries.length} 项</summary>
      {entries.map(([id, m]) => (
        <div className="microLegacy" key={id}>
          {m.kind === 'legacyMark'
            ? '已收藏 · ' + m.oldId
            : m.kind === 'legacyTask'
              ? m.row.day + ' · 计划 · ' + m.row.title
              : m.kind === 'legacyDraft'
                ? '草稿 · ' + m.oldId + ' · ' + m.row.note
                : m.kind === 'import'
                  ? m.row.day +
                    ' · ' +
                    m.row.title +
                    ' · ' +
                    Math.round(m.row.elapsed / 60000) +
                    ' 分钟　' +
                    m.row.note
                  : ''}
        </div>
      ))}
    </details>
  )
}
export function StudyLog({
  stats,
  onDrill,
  revisit,
}: {
  stats: StudyStats
  onDrill: (id: string) => void
  revisit: (key: string, id: string) => void
}) {
  const j = useWorkspace((s) => s.data.practice)
  const [course, choose] = useState<Course>(
    stats.history[0]?.[1].course || 'pm',
  )
  const [showAll, expand] = useState(false)
  const recent = stats.history
    .filter(
      ([, a]) =>
        a.course === course &&
        a.date >= offsetDate(-6) &&
        a.date <= dateKey() &&
        stats.active.some((l) => l.id === a.lesson),
    )
    .slice(0, 10)
  const guides = practiceEntries(j, 'guide').sort((a, b) => b[1].at - a[1].at)
  const [remove, ask] = useState('')
  return (
    <section className="practiceSurface studyLog">
      <div className="practiceRow">
        <h2>学习足迹</h2>
        <small>累计练习 {stats.days.size} 天</small>
      </div>
      <LegacyHistory j={j} />
      {!!stats.history.length && (
        <details className="microImport">
          <summary>AI 总结近 7 天，找出一个薄弱点</summary>
          <select
            aria-label="回顾科目"
            value={course}
            onChange={(e) => choose(e.target.value as Course)}
          >
            {Object.entries(courseNames).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <p className="practiceCaption">
            {recent.length
              ? '只使用当前方向下最近 ' +
                recent.length +
                ' 次练习的主题、能力和结果。'
              : '这门课最近没有练习。'}
          </p>
          {!!recent.length && (
            <Coach
              value={{
                模式: '按练习表现归纳一个薄弱点，给出下一次一分钟练习',
                方向: courseNames[course],
                类别:
                  course === 'en'
                    ? trackNames[stats.settings.track]
                    : undefined,
                数据: recent.map(([, a]) => ({
                  主题: a.title,
                  练习: a.skill,
                  结果: resultNames[a.result],
                })),
              }}
              subject={course}
              track={stats.settings.track}
              origin="近 7 天复盘"
              onDrill={onDrill}
            />
          )}
        </details>
      )}
      {guides.map(([id, g]) => (
        <details key={id} className="microImport">
          <summary>
            {g.date} · {g.coach.title}
          </summary>
          <CoachView
            data={g.coach}
            subject={g.course}
            origin={g.origin}
            stored
            track={g.track}
            onDrill={onDrill}
          />
          {remove === id ? (
            <div className="microActions">
              <span>保留已添加的回忆题</span>
              <button onClick={() => ask('')}>取消</button>
              <button className="red" onClick={() => setItem(id, undefined, g)}>
                确认删除讲解
              </button>
            </div>
          ) : (
            <button className="link" onClick={() => ask(id)}>
              删除讲解
            </button>
          )}
        </details>
      ))}
      {!stats.history.length && (
        <p className="practiceCaption">答完一道题，就会在这里留下记录。</p>
      )}
      {(showAll ? stats.history : stats.history.slice(0, 20)).map(([id, a]) => {
        const lesson = stats.all.find((l) => l.id === a.lesson)
        const active = lesson && enabled(lesson, stats.settings.track)
        return (
          <details key={id} className="practicePast">
            <summary>
              <small>
                {a.date} · {courseNames[a.course]}
              </small>
              <b>{a.title}</b>
              <small>
                {resultNames[a.result]} {a.coach ? ' · AI' : ''}
              </small>
            </summary>
            <p>{lesson?.prompt}</p>
            <p>我的回答　{a.response || '口头自评'}</p>
            {lesson && <p>参考答案　{lesson.answer}</p>}
            {a.note && <p>心得　{a.note}</p>}
            <AnswerNote entry={[id, a]} />
            <div className="microActions">
              {active && (
                <button onClick={() => revisit(id, a.lesson)}>回看讲解</button>
              )}
              {active && (
                <button onClick={() => onDrill(a.lesson)}>重新练习</button>
              )}
              {lesson && !active && <small>切换雅思方向后可重练</small>}
              {remove === id ? (
                <>
                  <button onClick={() => ask('')}>取消</button>
                  <button
                    className="red"
                    onClick={() => setItem(id, undefined, a)}
                  >
                    确认删除记录
                  </button>
                </>
              ) : (
                <button className="link" onClick={() => ask(id)}>
                  删除记录
                </button>
              )}
            </div>
            {!active && a.coach && (
              <CoachView
                data={a.coach}
                subject={a.course}
                origin={a.title}
                stored
                track={lesson?.track}
                onDrill={onDrill}
              />
            )}
          </details>
        )
      })}
      {stats.history.length > 20 && (
        <button onClick={() => expand(!showAll)}>
          {showAll ? '收起' : '更早的练习'}
        </button>
      )}
    </section>
  )
}
