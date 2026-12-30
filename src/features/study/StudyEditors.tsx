import { useState, type FormEvent } from 'react'
import { Icon } from '../../components/Icon'
import { dateKey } from '../../domain/dates'
import type { Topic } from '../../domain/model'
import { appendPlan, removeTopic, updateTopic } from '../../domain/study'
import { notify, ui, update, useWorkspace } from '../../store/workspace'
import { Prompt } from '../ai/Prompt'
import { studyDraft } from '../ai/drafts'
import { BindingEditor } from './Vault'

export function TopicEditor({ id }: { id?: string }) {
  const w = useWorkspace((s) => s.data)
  const topic = w.topics.find((t) => t.id === id)
  const [name, setName] = useState(topic?.name || '')
  const [removing, setRemoving] = useState(false)
  const [error, setError] = useState('')
  if (id && !topic) return <p>课题已移除。</p>
  function save(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    if (w.topics.some((t) => t.id !== id && t.name === name.trim()))
      return setError('已有同名课题，请换个名字。')
    const key = id || crypto.randomUUID()
    update((w) =>
      id
        ? updateTopic(w, id, { name: name.trim() })
        : {
            ...w,
            studyTopic: key,
            topics: [
              ...w.topics,
              { id: key, name: name.trim(), notes: [], color: '#8561dc' },
            ],
          },
    )
    ui({ dialog: null, studyView: 'topics' })
    notify(id ? '课题已更新' : '已添加学习课题')
  }
  return (
    <form onSubmit={save}>
      <label>
        课题名称
        <input
          autoFocus
          value={name}
          maxLength={60}
          required
          placeholder="例如 软件架构设计"
          onChange={(e) => {
            setName(e.target.value)
            setError('')
          }}
        />
      </label>
      {error && (
        <p role="alert" className="red">
          {error}
        </p>
      )}
      <div className="actions">
        <button className="primary" disabled={!name.trim()}>
          保存课题
        </button>
        {id && (
          <button
            type="button"
            className="link red"
            onClick={() => setRemoving(!removing)}
          >
            移除课题
          </button>
        )}
      </div>
      {id && removing && (
        <section className="card">
          <p>
            学习任务和历史专注会移到「其他学习」。内置笔记和 Obsidian
            文件都会保留。
          </p>
          <button
            type="button"
            className="red"
            onClick={() => {
              const data = useWorkspace.getState().data
              const changed = removeTopic(data, id)
              if (changed === data) return notify('请先结束该课题的专注')
              update(() => changed)
              ui({ dialog: null })
              notify('课题已移除')
            }}
          >
            确认移除课题
          </button>
        </section>
      )}
    </form>
  )
}

function StudyPlan({ topic }: { topic: Topic }) {
  const [steps, setSteps] = useState<{ title: string; due: string }[]>([])
  function confirm() {
    const w = useWorkspace.getState().data
    const next = appendPlan(w, topic.id, steps)
    const count = next.tasks.length - w.tasks.length
    if (!count) return notify('这些任务已在待办中')
    update(() => next)
    ui({ dialog: null })
    notify('已添加 ' + count + ' 项学习任务')
  }
  return (
    <>
      <Prompt
        label="AI 制定学习计划"
        scope="指令、课题名和日期。不会读取关联笔记。"
        placeholder="例如 用两周掌握基本用法，每周学习三次，安排一次实战练习。"
        initialOpen
        instruction='根据课题和指令拆分学习计划，返回 JSON 对象，格式为 {"steps":[{"title":"具体学习任务","due":"YYYY-MM-DD"}]}。共 1 到 12 项，未指定日期时 due 为空字符串。'
        context={{ topic: topic.name, today: dateKey() }}
        accept={(text) => setSteps(studyDraft(text))}
        reset={() => setSteps([])}
      />
      {!!steps.length && (
        <>
          <p className="help">
            将加入「{topic.name}」，同名待办会自动跳过。可以先修改标题和日期。
          </p>
          {steps.map((s, i) => (
            <div className="planStep" key={i}>
              <input
                aria-label={'任务 ' + (i + 1)}
                maxLength={100}
                value={s.title}
                onChange={(e) =>
                  setSteps(
                    steps.map((a, j) =>
                      i === j ? { ...a, title: e.target.value } : a,
                    ),
                  )
                }
              />
              <input
                aria-label={'截止日期 ' + (i + 1)}
                type="date"
                value={s.due}
                onChange={(e) =>
                  setSteps(
                    steps.map((a, j) =>
                      i === j ? { ...a, due: e.target.value } : a,
                    ),
                  )
                }
              />
              <button
                aria-label={'移除第 ' + (i + 1) + ' 步'}
                onClick={() => setSteps(steps.filter((_, j) => i !== j))}
              >
                <Icon name="close" />
              </button>
            </div>
          ))}
          <button
            className="primary"
            disabled={steps.some((s) => !s.title.trim())}
            onClick={confirm}
          >
            确认加入学习任务
          </button>
        </>
      )}
    </>
  )
}

export function StudyDialog({
  topic: id,
  kind,
}: {
  topic: string
  kind: 'studyPlan' | 'binding'
}) {
  const topic = useWorkspace((s) => s.data.topics.find((t) => t.id === id))
  if (!topic) return <p>课题已移除。</p>
  return kind === 'binding' ? (
    <BindingEditor topic={topic} />
  ) : (
    <StudyPlan topic={topic} />
  )
}
