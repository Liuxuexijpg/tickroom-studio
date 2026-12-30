import { useState, type FormEvent } from 'react'
import {
  experienceLabels,
  type Experience,
  type Project,
} from '../../domain/model'
import { receipt } from '../../domain/delivery'
import { profileHints, resumeText } from '../../domain/learning'
import { same } from '../../domain/cloud'
import { notify, ui, update, useWorkspace } from '../../store/workspace'
import { Prompt } from '../ai/Prompt'

type Key = keyof typeof experienceLabels
const hints: Record<Key, string> = {
  alias: '如 某物流企业仓储系统',
  domain: '服务对象与业务场景',
  level: '按正式立项文件填写，未知可留空',
  amount: '可注明币种和单位',
  scale: '如团队人数、站点、用户量',
  role: '如后端负责人、开发工程师',
  scope: '你负责的模块、决策和协作边界',
  stack: '如 Java、PostgreSQL、链路追踪',
  challenge: '原先的瓶颈是什么？你要解决什么？',
  action: '你亲自设计、实现或推动了什么？',
  outcome: '尽量写明基线、改进后的值和统计周期',
  evidence: '如评审记录、测试报告或数据出处',
  growth: '学会了什么，下次你会怎样做？',
}
const basics: Key[] = [
  'alias',
  'role',
  'domain',
  'level',
  'scale',
  'amount',
  'scope',
  'stack',
]
const retrospective: Key[] = [
  'challenge',
  'action',
  'outcome',
  'evidence',
  'growth',
]
export function ExperienceFields({
  value,
  change,
  review = false,
}: {
  value: Experience
  change: (next: Experience) => void
  review?: boolean
}) {
  return (
    <div className={review ? 'reflectionFields' : 'experienceFields'}>
      {(review ? retrospective : basics).map((k) => {
        const props = {
          name: 'experience-' + k,
          placeholder: hints[k],
          maxLength: review ? 2500 : 220,
          value: value[k] || '',
          onChange: (
            e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
          ) => change({ ...value, [k]: e.target.value }),
        }
        return (
          <label key={k}>
            {experienceLabels[k]}
            {review ? (
              <textarea rows={3} {...props} />
            ) : (
              <input
                {...props}
                list={k === 'level' ? 'levelOptions' : undefined}
              />
            )}
          </label>
        )
      })}
      {!review && (
        <datalist id="levelOptions">
          {['国家级', '省部级', '市厅级', '企业级', '团队内部'].map((t) => (
            <option key={t} value={t} />
          ))}
        </datalist>
      )}
    </div>
  )
}
export function ExperienceIntro({
  value,
  change,
  expanded = false,
}: {
  value: Experience
  change: (v: Experience) => void
  expanded?: boolean
}) {
  const [initiallyOpen] = useState(expanded)
  return (
    <details className="careerIntro" open={initiallyOpen || undefined}>
      <summary>
        项目背景与我的角色 <small>选填</small>
      </summary>
      <p>
        先记实际职责和项目规模。立项级别按真实依据填写，金额只保留在个人工作区和备份中。
      </p>
      <ExperienceFields value={value} change={change} />
    </details>
  )
}
export function ExperienceSummary({ p }: { p: Project }) {
  const e = p.experience || {}
  return (
    <section className="detailSection">
      <div className="subhead">
        <h3>个人复盘</h3>
        <button
          className="link blue"
          onClick={() => ui({ dialog: { kind: 'experience', id: p.id } })}
        >
          复盘与简历素材
        </button>
      </div>
      <p>
        {[e.role, e.scope, e.outcome].filter(Boolean).join(' · ') ||
          '记录自己的职责、行动、结果和成长。'}
      </p>
    </section>
  )
}
export function ExperienceEditor({ id }: { id: string }) {
  const w = useWorkspace((s) => s.data)
  const p = w.projects.find((project) => project.id === id)
  const [original] = useState(p?.experience)
  const [draft, setDraft] = useState<Experience>(original || {})
  const [suggestion, suggest] = useState('')
  const [custom, setCustom] = useState<string | undefined>(original?.resume)
  const [tab, setTab] = useState('record')
  if (!p) return <p>项目已删除。</p>
  const proof = [
    ...w.tasks
      .filter((t) => t.source === id && t.done)
      .map((t) =>
        [
          t.milestoneId &&
          p.milestones?.some(
            (m) => m.id === t.milestoneId && m.result !== 'accepted',
          )
            ? '任务已完成，待复验'
            : '任务',
          t.title,
          t.completedOn,
        ]
          .filter(Boolean)
          .join(' · '),
      ),
    ...(p.milestones || [])
      .filter((m) => m.result === 'accepted')
      .map((m) =>
        ['已通过节点', m.title, m.rounds?.at(-1)?.day, m.record]
          .filter(Boolean)
          .join(' · '),
      ),
    ...(receipt(p)
      ? ['签收 · ' + receipt(p)?.day + ' · ' + receipt(p)?.evidence]
      : []),
  ]
  const preview = resumeText(draft)
  const hints = profileHints(draft)
  const body = custom ?? preview
  function change(e: Experience) {
    setDraft(e)
    suggest('')
  }
  function save(e: FormEvent) {
    e.preventDefault()
    const latest = useWorkspace
      .getState()
      .data.projects.find((p) => p.id === id)
    if (!latest || latest.archived || !same(original, latest.experience))
      return notify('项目已变更，请核对最新版')
    update((w) => ({
      ...w,
      projects: w.projects.map((p) =>
        p.id === id ? { ...p, experience: { ...draft, resume: custom } } : p,
      ),
    }))
    ui({ dialog: null })
    notify('个人复盘已保存')
  }
  return (
    <form className="careerForm" onSubmit={save}>
      <h3>{p.name}</h3>
      <div className="ideaTabs">
        <button
          type="button"
          aria-pressed={tab === 'record'}
          onClick={() => setTab('record')}
        >
          个人经历
        </button>
        <button
          type="button"
          aria-pressed={tab === 'resume'}
          onClick={() => setTab('resume')}
        >
          简历预览
        </button>
      </div>
      {tab === 'record' ? (
        <fieldset disabled={p.archived}>
          <ExperienceIntro
            value={draft}
            change={change}
            expanded={!draft.role}
          />
          <details className="careerIntro">
            <summary>从项目中选取证据 · {proof.length} 项</summary>
            <p>
              以下属于项目记录，只有点选的条目会加入私密证据。请另写自己的工作。
            </p>
            <div className="proofList">
              {proof.map((line, n) => (
                <button
                  type="button"
                  key={n}
                  disabled={draft.evidence?.split('\n').includes(line)}
                  onClick={() => {
                    const next = [draft.evidence, line]
                      .filter(Boolean)
                      .join('\n')
                    if (next.length > 2500) return notify('证据较长，请先精简')
                    change({ ...draft, evidence: next })
                  }}
                >
                  {line}
                </button>
              ))}
            </div>
          </details>
          <ExperienceFields value={draft} change={change} review />
        </fieldset>
      ) : (
        <>
          <p className="help">
            默认使用对外简称。金额、证据、内部项目名、个人成长和任务原文不会自动带入。任务完成并不代表客户已验收，请自行核对公开范围。
          </p>
          {draft.outcome && !draft.evidence && (
            <p role="status" className="plannerAlert">
              这条成果还没有记录出处。对外使用前请核对结论和数字。
            </p>
          )}
          {hints.length > 0 && (
            <ul className="profileHints">
              {hints.map((h) => (
                <li key={h}>{h}</li>
              ))}
            </ul>
          )}
          {custom !== undefined && (
            <small>
              当前为单独编辑的草稿。如需带入新的项目经历，请点击“按经历重新整理”。
            </small>
          )}
          <label>
            可编辑的简历素材
            <textarea
              className="resumePreview"
              value={body}
              readOnly={p.archived}
              maxLength={12000}
              onChange={(e) => {
                setCustom(e.target.value)
                suggest('')
              }}
            />
          </label>
          <div className="actions">
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(body)
                  notify('已复制简历素材')
                } catch {
                  notify('请在预览中选中文字复制')
                }
              }}
            >
              复制简历素材
            </button>
            {!p.archived && (
              <button type="button" onClick={() => setCustom(undefined)}>
                按经历重新整理
              </button>
            )}
          </div>
          {!p.archived && (
            <Prompt
              key={body}
              label="AI 精简简历"
              scope="仅发送指令和上面的简历预览"
              context={body}
              placeholder="突出我解决的技术难点"
              initialText="压缩成两到三条简历要点，不增加任何事实。"
              instruction="只改写用户提供的简历要点，保留个人与团队的职责边界。绝不补写金额、级别、指标、职级或已验收结论。直接返回纯文本。"
              reset={() => suggest('')}
              accept={(text) => {
                if (!text.trim() || text.length > 12000)
                  throw Error('草稿长度无效')
                suggest(text.trim())
              }}
            />
          )}
          {suggestion && (
            <div className="ideaProposal">
              <p>{suggestion}</p>
              <button
                type="button"
                onClick={() => {
                  setCustom(suggestion)
                  suggest('')
                }}
              >
                采用草稿
              </button>
              <button type="button" onClick={() => suggest('')}>
                放弃
              </button>
            </div>
          )}
        </>
      )}
      {p.archived ? (
        <small>已归档，只读查看。</small>
      ) : (
        <div className="actions ideaSave">
          <button className="primary" type="submit">
            保存复盘
          </button>
          <button
            type="button"
            onClick={() => setTab(tab === 'record' ? 'resume' : 'record')}
          >
            {tab === 'record' ? '查看简历' : '返回经历'}
          </button>
        </div>
      )}
    </form>
  )
}
