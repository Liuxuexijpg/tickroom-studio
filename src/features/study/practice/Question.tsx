import { useEffect, useState, useRef } from 'react'
import { Icon } from '../../../components/Icon'
import {
  coachContext,
  previousAttempt,
  recallMessage,
  courseNames,
  recordAnswer,
  resultNames,
  trackNames,
  practiceStats,
  type Lesson,
  type Attempt,
  type Outcome,
  type StudyStats,
} from '../../../domain/practice'
import { dateKey, dayGap } from '../../../domain/dates'
import { notify, useWorkspace } from '../../../store/workspace'
import { savePractice, setItem } from './journal'
import { Coach, LogicMap } from './Coach'

function AudioLine({ text }: { text: string }) {
  const [playing, setPlaying] = useState(false)
  const [problem, setProblem] = useState('')
  const supported =
    typeof speechSynthesis !== 'undefined' &&
    typeof SpeechSynthesisUtterance !== 'undefined'
  useEffect(
    () => () => {
      if (supported) speechSynthesis.cancel()
    },
    [supported],
  )
  function listen(rate: number) {
    if (!supported) return
    try {
      speechSynthesis.cancel()
      const line = new SpeechSynthesisUtterance(text)
      line.lang = 'en-GB'
      line.rate = rate
      line.onend = () => setPlaying(false)
      line.onerror = (e) => {
        setPlaying(false)
        if (!['interrupted', 'canceled'].includes(e.error))
          setProblem('暂时无法朗读，可以打开下方原文练习。')
      }
      setProblem('')
      setPlaying(true)
      speechSynthesis.speak(line)
    } catch {
      setProblem('设备未提供语音，请展开原文。')
      setPlaying(false)
    }
  }
  return (
    <div className="practiceAudio">
      {supported ? (
        <div className="microActions">
          <button
            onClick={() =>
              playing
                ? (speechSynthesis.cancel(), setPlaying(false))
                : listen(1)
            }
          >
            <Icon name={playing ? 'pause' : 'play'} />
            {playing ? '停止朗读' : '听一遍'}
          </button>
          <button disabled={playing} onClick={() => listen(0.74)}>
            慢速
          </button>
          <small>设备朗读</small>
        </div>
      ) : (
        <small>此设备不支持朗读，可以直接读原文。</small>
      )}
      {problem && <small role="status">{problem}</small>}
      <details open={!supported || !!problem}>
        <summary>查看听力原文</summary>
        <p lang="en">{text}</p>
      </details>
    </div>
  )
}

export function AnswerNote({ entry }: { entry: [string, Attempt] }) {
  const [key, row] = entry
  const [note, write] = useState(row.note || '')
  const [base, rebase] = useState(row.note)
  const save = () => {
    if (
      savePractice((j) => {
        const current = j[key]
        if (current?.kind !== 'attempt' || current.note !== base)
          throw Error('笔记已在别处修改，请重新打开这条作答。')
        j[key] = { ...current, note }
        return j
      })
    ) {
      rebase(note)
      notify('已记在本题下方')
    }
  }
  return (
    <details className="answerNote">
      <summary>
        <Icon name="note" />
        {row.note ? '我的错因与心得' : '记下错因或心得'}
      </summary>
      <textarea
        rows={3}
        value={note}
        maxLength={2000}
        onChange={(e) => write(e.target.value)}
        placeholder="刚才是在哪里想岔了？"
      />
      <button onClick={save} disabled={note === (base || '')}>
        保存心得
      </button>
    </details>
  )
}
export function Question({
  lesson,
  stats,
  answered,
  showAnswer,
  finish,
  next,
  change,
  onDrill,
}: {
  lesson: Lesson
  stats: StudyStats
  answered?: [string, Attempt]
  showAnswer: (key: string) => void
  finish: () => void
  next: () => void
  change: () => void
  onDrill: (id: string) => void
}) {
  const [start] = useState(() => Date.now())
  const [shown, show] = useState(false)
  const [draft, write] = useState('')
  const [ask, explore] = useState(false)
  const [compare, include] = useState('')
  const [map, openMap] = useState(false)
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (ask || map) panel.current?.scrollIntoView({ block: 'nearest' })
  }, [ask, map])
  const [locked, setLocked] = useState(false)
  const [prior] = useState(() => stats.latest.get(lesson.id))
  const starKey = 'star:' + lesson.id
  const star = useWorkspace((s) => s.data.practice?.[starKey])
  const result = answered?.[1]
  const previous = result ? previousAttempt(stats, result) : undefined
  const key = previous
    ? JSON.stringify([previous.at, previous.response, previous.result])
    : undefined
  const wrong = result?.result === 'again'
  const recorded = result && result.date !== dateKey()
  const label = result
    ? recorded
      ? '作答回顾'
      : wrong
        ? '今天已完成 · 下次再练'
        : '今天已完成'
    : stats.returning
      ? '不用补课 · 只答一道'
      : prior && prior.next <= dateKey()
        ? '回忆一道 · 约 1 分钟'
        : '只答一道 · 约 1 分钟'
  const duration = result ? dayGap(result.next) : 0
  function submit(response: string, value: Outcome = 'good') {
    if (locked || result) return
    const k = 'answer:' + crypto.randomUUID()
    setLocked(true)
    if (
      savePractice((j) => {
        const st = practiceStats(j)
        if (!st.active.some((l) => l.id === lesson.id))
          throw Error('题目或练习方向已更改，请重新选题。')
        j[k] = recordAnswer(
          lesson,
          st.latest.get(lesson.id),
          response,
          value,
          (Date.now() - start) / 1000,
        )
        return j
      })
    )
      showAnswer(k)
    setLocked(false)
  }
  const activeTrack = lesson.track || stats.settings.track
  return (
    <article
      className={'practiceSurface questionCard' + (result ? ' answered' : '')}
    >
      <div className="practiceRow">
        <span className={'answerStamp' + (result ? ' done' : '')}>
          <Icon name={result ? 'check' : 'clock'} />
          {label}
        </span>
        <button
          className="link"
          aria-label={star ? '取消收藏' : '收藏这道题'}
          aria-pressed={!!star}
          onClick={() =>
            setItem(
              starKey,
              star ? undefined : { kind: 'star', lesson: lesson.id },
              star,
            )
          }
        >
          <Icon name="pin" />
          {star ? '已收藏' : '收藏'}
        </button>
      </div>
      <div className="practiceMeta">
        {courseNames[lesson.course]} · {lesson.skill}{' '}
        {lesson.course === 'en' &&
          lesson.track &&
          ' · ' + trackNames[lesson.track]}
        <span>{lesson.title}</span>
      </div>
      <h2
        className="exerciseText"
        lang={lesson.course === 'en' ? 'en' : undefined}
      >
        {lesson.prompt}
      </h2>
      {lesson.speech && <AudioLine text={lesson.speech} />}
      {lesson.choices ? (
        <div className="exerciseOptions">
          {lesson.choices.map((x, i) => {
            const mark = !!result && i === lesson.correct
            const bad = !!result && x === result.response && !mark
            return (
              <button
                key={x}
                disabled={!!result || locked}
                className={mark ? 'isAnswer' : bad ? 'isWrong' : ''}
                onClick={() => submit(x)}
              >
                <b>{'ABC'[i]}</b>
                <span>{x}</span>
                {(mark || bad) && (
                  <>
                    <small>{bad ? '你的选择' : '参考答案'}</small>
                    <Icon name={mark ? 'check' : 'close'} />
                  </>
                )}
              </button>
            )
          })}
        </div>
      ) : !result ? (
        <div className="practiceOpen">
          <textarea
            aria-label="我的回答"
            placeholder={
              lesson.skill === '口语'
                ? '先说一句。也可以打出来，请 AI 帮你改表达。'
                : '先自己想一句，写下来或直接在心里回答。'
            }
            maxLength={1600}
            value={draft}
            disabled={shown}
            onChange={(e) => write(e.target.value)}
            rows={3}
          />
          {!shown ? (
            <button className="primary" onClick={() => show(true)}>
              看参考答案并自评
            </button>
          ) : (
            <>
              <p>{lesson.answer}</p>
              <p>{lesson.explanation}</p>
              <div className="microActions">
                {(['again', 'hard', 'good', 'easy'] as const).map((k) => (
                  <button
                    key={k}
                    onClick={() => submit(draft, k)}
                    disabled={locked}
                  >
                    {resultNames[k]}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="practiceOpen">
          <p>
            <b>我的回答</b>　{result.response || '口头作答'} ·{' '}
            {resultNames[result.result]}
          </p>
          <p>
            <b>参考表达</b>　{lesson.answer}
          </p>
        </div>
      )}
      {!result && (
        <div className="practiceRow microEnd">
          <small>
            {lesson.choices ? '点选就完成，不计时。' : '参考答案仅供对照。'}
          </small>
          <button className="link" onClick={change}>
            换一道 <Icon name="arrow" />
          </button>
        </div>
      )}
      {result && answered && (
        <>
          <section className="answerWhy" role="status">
            <h3>
              {lesson.choices
                ? wrong
                  ? '看这里，容易混淆'
                  : '答对了'
                : '对照要点'}
            </h3>
            <p>{lesson.explanation}</p>
            {previous && (
              <details className="recallCompare">
                <summary>{recallMessage(lesson, previous, result)}</summary>
                <p>
                  {previous.date}　{previous.response || '口头作答'} ·{' '}
                  {resultNames[previous.result]}
                </p>
                {previous.note && <p>上次的心得　{previous.note}</p>}
              </details>
            )}
            <small>
              {recorded
                ? '作答于 ' + result.date
                : duration === 1
                  ? '明天再回忆一次。'
                  : duration > 0
                    ? duration + ' 天后再回忆。'
                    : '现在可以复习。'}
            </small>
          </section>
          <div className="microActions questionDone">
            <button className="primary" onClick={finish}>
              <Icon name="check" />
              今天就到这
            </button>
            <button onClick={next}>
              再来一道 <Icon name="arrow" />
            </button>
          </div>
          <div className="microActions microMore" ref={panel}>
            <button
              aria-expanded={ask}
              onClick={() => {
                explore(!ask)
                include('')
                if (!ask) openMap(false)
                requestAnimationFrame(() =>
                  panel.current?.scrollIntoView({ block: 'start' }),
                )
              }}
            >
              <Icon name="spark" />
              {result.coach ? '回看 AI 讲解' : '让 AI 讲透'}
            </button>
            <button
              aria-expanded={map}
              onClick={() => {
                openMap(!map)
                requestAnimationFrame(() =>
                  panel.current?.scrollIntoView({ block: 'start' }),
                )
              }}
            >
              <Icon name="layers" />
              逻辑图自测
            </button>
            <AnswerNote entry={answered} />
          </div>
          {map && <LogicMap title={lesson.title} branches={lesson.branches} />}
          {ask && (
            <>
              {previous?.response && key && (
                <label className="comparePrompt">
                  <input
                    type="checkbox"
                    checked={compare === key}
                    onChange={(e) => include(e.target.checked ? key : '')}
                  />
                  对比上次作答（额外发送上次回答与结果，不含心得）
                </label>
              )}
              <Coach
                value={coachContext(
                  stats.settings,
                  lesson,
                  result,
                  compare === key ? previous : undefined,
                )}
                origin={lesson.title}
                subject={lesson.course}
                attempt={answered}
                track={activeTrack}
                onDrill={onDrill}
              />
            </>
          )}
        </>
      )}
    </article>
  )
}
