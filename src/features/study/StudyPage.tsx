import { lazy, Suspense } from 'react'
import { openRow } from '../../components/TaskActions'
import { useState } from 'react'

import { Heading, Panel } from '../../components/Common'
import { Icon } from '../../components/Icon'
import type { Topic } from '../../domain/model'
import { statusLabels } from '../../domain/model'
import { currentTopic, topicTasks } from '../../domain/study'
import { noteTitle, noteUrl, validNote } from '../../domain/obsidian'
import { minutesFor } from '../../domain/focus'
import { duration, dueLabel, dayGap } from '../../domain/dates'
import {
  navigate,
  openStudyDigest,
  useUI,
  ui,
  update,
  toggleFocus,
  toggleTask,
  useWorkspace,
} from '../../store/workspace'
import { openNote } from '../notes/NotesPage'
import { DeskIllustration } from './StudyDesk'

function openLibrary() {
  ui({ library: 'obsidian' })
  navigate('notes')
}
function select(id: string) {
  update((w) => ({ ...w, studyTopic: id }))
}
function TopicDetails({ topic }: { topic: Topic }) {
  const w = useWorkspace((s) => s.data)
  const { tasks, next, done } = topicTasks(w, topic.id)
  const [completed, setCompleted] = useState(false)
  const progress = tasks.length ? Math.round((done * 100) / tasks.length) : 0
  const binding =
    topic.obsidian && validNote(topic.obsidian) ? topic.obsidian : null
  const busy = ['running', 'paused'].includes(w.timer.phase)
  const current = busy && w.timer.source === topic.id
  const blocked = busy && !current
  const liveTask = current && tasks.find((t) => t.id === w.timer.taskId)
  const start = () => {
    if (current) {
      toggleFocus()
      return
    }
    if (blocked) return
    toggleFocus(topic.id, next?.id)
  }
  const add = () => ui({ dialog: { kind: 'task', source: topic.id } })
  const bind = () => ui({ dialog: { kind: 'binding', topic: topic.id } })
  const waiting = tasks.length > done && !next
  return (
    <div className="studyContent">
      <section className="studyHero">
        <div className="studyBar">
          <span className="topicName">{topic.name}</span>
          <button
            className="topicEdit"
            aria-label="编辑课题"
            onClick={() => ui({ dialog: { kind: 'topic', id: topic.id } })}
          >
            <Icon name="edit" />
          </button>
          <small>
            本周{' '}
            {duration(minutesFor(w, topic.id, true))
              .replace('h', ' 小时 ')
              .replace('m', ' 分钟')}
          </small>
        </div>
        <div className="studyScene">
          <div className="studyPrompt">
            <small>
              {current
                ? w.timer.phase === 'running'
                  ? '正在专注'
                  : '已暂停'
                : waiting
                  ? '等待中'
                  : next
                    ? '下一步'
                    : '课题学习'}
            </small>
            <h2>
              {current
                ? liveTask
                  ? liveTask.title
                  : topic.name
                : next?.title ||
                  (waiting
                    ? '所有剩余任务都在等待'
                    : tasks.length
                      ? '任务已全部完成，回顾学习笔记'
                      : '安排第一个学习任务')}
            </h2>
            <div className="startStudy">
              {binding && !current && !blocked ? (
                <a className="primary" href={noteUrl(binding)} onClick={start}>
                  <Icon name="play" />
                  继续学习
                </a>
              ) : (
                <button className="primary" disabled={blocked} onClick={start}>
                  <Icon
                    name={
                      current && w.timer.phase === 'running' ? 'pause' : 'play'
                    }
                  />
                  {current
                    ? w.timer.phase === 'running'
                      ? '暂停专注'
                      : '继续专注'
                    : '继续学习'}
                </button>
              )}
              <small>
                {blocked
                  ? '请先结束另一轮专注'
                  : current
                    ? '本轮 ' + w.timer.minutes + ' 分钟'
                    : w.timer.minutes +
                      ' 分钟' +
                      (binding ? ' · 打开笔记' : '')}
              </small>
            </div>
          </div>
          <DeskIllustration />
        </div>
      </section>
      <div className="studyBinding">
        <div className="vaultInfo">
          <i>
            <Icon name="gem" />
          </i>
          <div>
            <strong>
              {binding ? noteTitle(binding.file) : 'Obsidian 课题首页'}
            </strong>
            <small>
              {binding
                ? binding.vault + ' / ' + binding.file
                : '关联已有笔记，开始学习时一起打开'}
            </small>
          </div>
        </div>
        <div className="bindingButtons">
          {binding && (
            <button className="link" onClick={bind}>
              更换 / 解绑
            </button>
          )}
          {binding ? (
            <a className="obsLink" href={noteUrl(binding)}>
              在 Obsidian 打开 <Icon name="external" />
            </a>
          ) : (
            <button onClick={bind}>
              <Icon name="plus" />
              绑定 Obsidian
            </button>
          )}
        </div>
      </div>
      <Panel
        title="学习任务"
        action={
          <div className="studyButtons">
            <button
              className="link"
              onClick={() =>
                ui({ dialog: { kind: 'studyPlan', topic: topic.id } })
              }
            >
              <Icon name="spark" />
              AI 计划
            </button>
            <button onClick={add}>
              <Icon name="plus" />
              新任务
            </button>
          </div>
        }
      >
        {!!tasks.length && (
          <div className="studyMeter">
            <div>
              <i style={{ width: progress + '%' }} />
            </div>
            <small>
              {done} / {tasks.length} 已完成
            </small>
          </div>
        )}
        {!tasks.length && (
          <div className="empty">
            还没有学习任务。添加下一步，或用 AI 拆分学习计划。
          </div>
        )}
        {tasks
          .filter((t) => !t.done || completed)
          .map((t) => {
            const gap = dayGap(t.due)
            return (
              <div
                className={'studyTask' + (t.done ? ' finished' : '')}
                onClick={(e) =>
                  openRow(e, () => ui({ dialog: { kind: 'task', id: t.id } }))
                }
                key={t.id}
              >
                <input
                  aria-label={(t.done ? '重新打开 ' : '完成 ') + t.title}
                  type="checkbox"
                  checked={t.done}
                  onChange={() => toggleTask(t.id)}
                />
                <button
                  onClick={() => ui({ dialog: { kind: 'task', id: t.id } })}
                >
                  {t.title}
                </button>
                <small>{t.done ? '已完成' : statusLabels[t.status]}</small>
                <small className={!t.done && gap < 0 ? 'red' : ''}>
                  {t.done
                    ? (t.completedOn || '').slice(5)
                    : gap < 0
                      ? '逾期 ' + -gap + ' 天'
                      : dueLabel(t.due)}
                </small>
              </div>
            )
          })}
        {!!done && (
          <button
            className="more"
            aria-expanded={completed}
            onClick={() => setCompleted(!completed)}
          >
            {completed ? '收起已完成' : '查看已完成'} · {done}
          </button>
        )}
      </Panel>
      <Panel
        title="内置笔记"
        action={
          <button
            className="link"
            onClick={() => ui({ dialog: { kind: 'note', topic: topic.id } })}
          >
            <Icon name="plus" />
            新笔记
          </button>
        }
      >
        {!topic.notes.length ? (
          <div className="empty">可选。也可以只在 Obsidian 中记录。</div>
        ) : (
          <div className="studyNotes">
            {topic.notes.map((n) => (
              <button key={n} onClick={() => openNote(n)}>
                <Icon name="note" />
                {n}
              </button>
            ))}
          </div>
        )}
      </Panel>
    </div>
  )
}

const PracticePage = lazy(() =>
  import('./practice/PracticePage').then((m) => ({ default: m.PracticePage })),
)
const LearningDigest = lazy(() =>
  import('./digest/LearningDigest').then((m) => ({
    default: m.LearningDigest,
  })),
)
export function StudyPage({ compact = false }: { compact?: boolean }) {
  const w = useWorkspace((s) => s.data)
  const section = useUI((s) => s.studyView)
  const digest = section === 'digest' && !compact
  const practice = !compact && (!section || section === 'practice')
  const active = w.topics.find((t) => t.id === w.studyTopic) || currentTopic(w)
  const add = (
    <button
      className="primary"
      onClick={() => ui({ dialog: { kind: 'topic' } })}
    >
      <Icon name="plus" />
      新建课题
    </button>
  )
  return (
    <div className={'studyPage' + (compact ? ' compact' : '')}>
      {compact ? (
        <div className="studyShortcuts">
          <button
            className="link blue"
            onClick={() => {
              navigate('study')
              ui({ studyView: 'topics' })
            }}
          >
            进入学习中心
            <Icon name="arrow" />
          </button>
          <button className="link" onClick={openStudyDigest}>
            <Icon name="note" />
            学习日报
          </button>
          {add}
        </div>
      ) : (
        <Heading
          title="学习中心"
          action={
            <div className="studyButtons">
              <button onClick={openLibrary}>
                <Icon name="gem" />
                Obsidian 仓库
              </button>
              {!digest && !practice && add}
            </div>
          }
        />
      )}
      {!compact && (
        <div className="studyViewTabs" role="group" aria-label="学习视图">
          <button
            type="button"
            aria-pressed={practice}
            onClick={() => ui({ studyView: 'practice' })}
          >
            <Icon name="spark" />
            小步学习
          </button>
          <button
            type="button"
            aria-pressed={!digest && !practice}
            onClick={() => ui({ studyView: 'topics' })}
          >
            <Icon name="study" />
            学习课题
          </button>
          <button
            type="button"
            aria-pressed={!!digest}
            onClick={() => ui({ studyView: 'digest' })}
          >
            <Icon name="note" />
            学习日报
          </button>
        </div>
      )}
      {practice || digest ? (
        <Suspense
          fallback={
            <p className="help" role="status">
              正在打开{practice ? '练习' : '学习日报'}…
            </p>
          }
        >
          {practice ? <PracticePage /> : <LearningDigest />}
        </Suspense>
      ) : !active ? (
        <div className="surface portfolioEmpty">
          <DeskIllustration />
          <h2>从一个课题开始</h2>
          <p>添加学习任务，再绑定你的第一篇笔记。</p>
        </div>
      ) : (
        <div className="studyLayout">
          <div className="studyList">
            <h3>
              学习课题 <small>{w.topics.length}</small>
            </h3>
            {w.topics.map((t) => {
              const items = w.tasks.filter((i) => i.source === t.id)
              const done = items.filter((i) => i.done).length
              return (
                <button
                  key={t.id}
                  onClick={() => select(t.id)}
                  aria-pressed={active.id === t.id}
                >
                  <Icon name={t.obsidian ? 'gem' : 'book'} />
                  <span>
                    {t.name}
                    <small>
                      {items.length
                        ? done + ' / ' + items.length + ' 已完成'
                        : '暂无任务'}
                    </small>
                  </span>
                  {active.id === t.id && <Icon name="chev" />}
                </button>
              )
            })}
          </div>
          <TopicDetails topic={active} key={active.id} />
        </div>
      )}
    </div>
  )
}
