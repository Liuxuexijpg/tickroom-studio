import { useState } from 'react'
import { Icon } from '../../../components/Icon'
import {
  cardsFromCoach,
  coachingNote,
  courseNames,
  preferences,
  readCoaching,
  studyInstruction,
  trackNames,
  type Branch,
  type Coaching,
  type Course,
  type Attempt,
  type Track,
} from '../../../domain/practice'
import { dateKey } from '../../../domain/dates'
import { same } from '../../../domain/cloud'
import { useConnection } from '../../ai/connection'
import { InlineModel } from '../../ai/ModelSettings'
import { useRequest } from '../../ai/useRequest'
import { downloadReport } from '../../ai/ReportDraft'
import { notify, ui, useWorkspace, update } from '../../../store/workspace'
import { savePractice } from './journal'

export function LogicMap({
  title,
  branches,
}: {
  title: string
  branches: Branch[]
}) {
  const [hidden, hide] = useState(false)
  const [shown, reveal] = useState<number[]>([])
  return (
    <section className="logicMap" aria-label="逻辑结构图">
      <div className="practiceRow">
        <h3>
          <Icon name="layers" />
          逻辑结构图
        </h3>
        <button
          className="link blue"
          onClick={() => {
            hide(!hidden)
            reveal([])
          }}
        >
          {hidden ? '全部显示' : '遮住要点自测'}
        </button>
      </div>
      <div className="logicTree">
        <strong>{title}</strong>
        <div>
          {branches.map((b, i) => {
            const visible = !hidden || shown.includes(i)
            return (
              <div className="logicLimb" key={i}>
                <button
                  aria-expanded={visible}
                  disabled={!hidden}
                  onClick={() =>
                    reveal(
                      visible ? shown.filter((v) => v !== i) : [...shown, i],
                    )
                  }
                >
                  <small>{b.relation}</small>
                  <b>{visible ? b.point : '想一想，点此揭晓'}</b>
                  {visible && <span>{b.example}</span>}
                </button>
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}

export function CoachView({
  data,
  origin,
  subject,
  attempt,
  track,
  stored = false,
  onDrill,
}: {
  data: Coaching
  origin: string
  subject: Course
  attempt?: [string, Attempt]
  track?: Track
  stored?: boolean
  onDrill: (id: string) => void
}) {
  const journal = useWorkspace((s) => s.data.practice)
  const has = (n: number) =>
    Object.entries(journal || {}).find(
      ([, v]) =>
        v.kind === 'card' &&
        v.course === subject &&
        v.prompt === data.recall[n].prompt &&
        v.answer === data.recall[n].answer &&
        v.track === (subject === 'en' ? track : undefined),
    )?.[0]
  const [selected, setSelected] = useState(() =>
    data.recall.map((_, i) => i).filter((i) => !has(i)),
  )
  const [saved, mark] = useState(stored)
  const pending = selected.filter((n) => !has(n))
  const keep = () => {
    if (
      savePractice((j) => {
        if (!saved) {
          if (attempt) {
            const [key, source] = attempt
            const current = j[key]
            if (
              current?.kind !== 'attempt' ||
              !same(current.coach, source.coach) ||
              current.at !== source.at
            )
              throw Error('原作答已变化，请重新打开。')
            j[key] = { ...current, coach: data }
          } else
            j['guide:' + crypto.randomUUID()] = {
              kind: 'guide',
              coach: data,
              date: dateKey(),
              at: Date.now(),
              course: subject,
              origin,
              track,
            }
        }
        return {
          ...j,
          ...cardsFromCoach(data, subject, origin, pending, Date.now(), track),
        }
      })
    ) {
      mark(true)
      notify(
        pending.length
          ? '已加入 ' + pending.length + ' 道回忆题'
          : '已保留讲解',
      )
    }
  }
  function toNote() {
    let name = '学习 · ' + data.title
    update((w) => {
      let n = 1
      while (Object.hasOwn(w.notes, name))
        name = '学习 · ' + data.title + ' (' + ++n + ')'
      return {
        ...w,
        notes: {
          ...w.notes,
          [name]: '# ' + name + '\n\n' + coachingNote(data, origin),
        },
      }
    })
    ui({ page: 'notes', library: 'internal', note: name })
  }
  return (
    <section className="coachResult">
      <div className="practiceRow">
        <h2>{data.title}</h2>
        <small>AI 辅助 · 请核对原文</small>
      </div>
      <p>{data.summary}</p>
      <p className="coachFeedback">{data.feedback}</p>
      <LogicMap title={data.title} branches={data.branches} />
      <h3>换个情境，还能答出来吗？</h3>
      {data.recall.map((q, i) => {
        const key = has(i)
        return (
          <div key={i} className="recallEntry">
            <label>
              <input
                type="checkbox"
                checked={!!key || selected.includes(i)}
                disabled={!!key}
                onChange={(e) =>
                  setSelected(
                    e.target.checked
                      ? [...selected, i]
                      : selected.filter((n) => n !== i),
                  )
                }
              />
              {q.prompt}
            </label>
            <details>
              <summary>看参考答案</summary>
              <p>{q.answer}</p>
            </details>
            {key && (
              <button onClick={() => onDrill(key)}>
                现在试一题 <Icon name="arrow" />
              </button>
            )}
          </div>
        )
      })}
      <div className="microActions">
        <button
          className="primary"
          onClick={keep}
          disabled={saved && !pending.length}
        >
          <Icon name="check" />
          {pending.length
            ? '保留讲解并加入 ' + pending.length + ' 道题'
            : saved
              ? '已保留讲解'
              : '只保留讲解'}
        </button>
        <button onClick={toNote}>
          <Icon name="note" />
          另存为内置笔记
        </button>
        <button
          onClick={() =>
            downloadReport('学习 · ' + data.title, coachingNote(data, origin))
          }
        >
          下载 .md
        </button>
      </div>
    </section>
  )
}

export function Coach({
  value,
  origin,
  subject,
  attempt,
  track,
  onDrill,
}: {
  value: object | null
  origin: string
  subject: Course
  attempt?: [string, Attempt]
  track?: Track
  onDrill: (id: string) => void
}) {
  const { ready, key, config, label } = useConnection()
  const { busy, run, error, cancel } = useRequest()
  const [preview, show] = useState<Coaching>()
  const [basedOn, lock] = useState('')
  const input = value ? JSON.stringify(value, null, 2) : ''
  const live = basedOn === input
  const data = live && preview ? preview : attempt?.[1].coach
  const [generation, bump] = useState(0)
  function coach() {
    if (!input || !ready || !config || busy) return
    lock(input)
    show(undefined)
    void run(
      { ...config, jsonOutput: true, simpleSummary: true },
      key,
      studyInstruction,
      input,
      (result) => {
        show(readCoaching(result))
        bump((n) => n + 1)
      },
    )
  }
  return (
    <section className="coachBox">
      <div className="practiceRow">
        <h3>
          <Icon name="spark" />
          AI 教练
        </h3>
        <small>{label}</small>
      </div>
      <p>
        {attempt
          ? '讲清这道题，找出容易混淆的地方，再出两道新题。'
          : '提炼重点，画出逻辑结构图，生成能用来复习的短题。'}
      </p>
      {input && (
        <details>
          <summary>查看将发送给模型的内容</summary>
          <pre>{input}</pre>
        </details>
      )}
      {!ready && <InlineModel />}
      <div className="microActions">
        {busy ? (
          <button onClick={cancel}>正在整理，点击停止</button>
        ) : (
          <button
            className="primary"
            disabled={!ready || !input}
            onClick={coach}
          >
            <Icon name="spark" />
            {data
              ? '重新生成'
              : attempt
                ? '请 AI 讲这道题'
                : '生成总结和逻辑图'}
          </button>
        )}
        <small>点击生成才发送，可能产生模型费用。</small>
      </div>
      {error && (
        <p className="red" role="alert">
          {error}
        </p>
      )}
      {!live && basedOn && <p role="status">内容已修改，请重新生成。</p>}
      {data && (
        <CoachView
          key={generation}
          data={data}
          origin={origin}
          subject={subject}
          track={track}
          stored={same(data, attempt?.[1].coach)}
          attempt={attempt}
          onDrill={onDrill}
        />
      )}
    </section>
  )
}

export function Material({
  source,
  onDrill,
}: {
  source?: { name: string; text: string }
  onDrill: (id: string) => void
}) {
  const settings = preferences(useWorkspace((s) => s.data.practice))
  const [subject, choose] = useState<Course>('own')
  const [text, change] = useState(source?.text || '')
  const origin = source?.name || '学习材料'
  return (
    <section className="practiceSurface">
      <div className="practiceRow">
        <h2>把材料变成练习</h2>
        <select
          aria-label="练习科目"
          value={subject}
          onChange={(e) => choose(e.target.value as Course)}
        >
          {(['own', 'pm', 'en'] as const).map((k) => (
            <option key={k} value={k}>
              {courseNames[k]}
            </option>
          ))}
        </select>
      </div>
      <p className="practiceCaption">
        {source
          ? '取自「' + origin + '」，已选文字或正文前 6000 字。'
          : '可以粘贴一段教材，也可从学习日报、内置笔记或 Obsidian 正文点「提炼练习」。'}{' '}
        请先删去私人信息，只保留要学的内容。
      </p>
      <textarea
        aria-label="学习材料"
        placeholder="粘贴一小段想弄懂的内容…"
        value={text}
        maxLength={6000}
        onChange={(e) => change(e.target.value)}
        rows={7}
      />
      <small>{text.length} / 6000　原文不会随讲解保存。</small>
      <Coach
        subject={subject}
        track={settings.track}
        origin={origin}
        onDrill={onDrill}
        value={
          text.trim()
            ? {
                模式: '材料提炼',
                方向: courseNames[subject],
                类别: subject === 'en' ? trackNames[settings.track] : undefined,
                材料: text.trim(),
              }
            : null
        }
      />
    </section>
  )
}
