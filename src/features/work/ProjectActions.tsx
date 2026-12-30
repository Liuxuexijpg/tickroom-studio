import { useState, type FormEvent } from 'react'
import { Prompt } from '../ai/Prompt'
import {
  acceptanceStates,
  type Milestone,
  type Project,
} from '../../domain/model'
import { active } from '../../domain/selectors'
import { nodeDate, receipt, review, needsReview } from '../../domain/delivery'
import { same } from '../../domain/cloud'
import { ReviewHistory } from './DeliveryHistory'
import { dateKey, dayGap } from '../../domain/dates'
import {
  deleteProject,
  projectStages,
  nextAcceptance,
  stageSuggestion,
} from '../../domain/workflow'
import {
  useWorkspace,
  useUI,
  ui,
  update,
  notify,
  confirmWrite,
  openTimeline,
} from '../../store/workspace'
import { Icon } from '../../components/Icon'

export function CreateMenu() {
  const w = useWorkspace((s) => s.data),
    drawer = useUI((s) => s.drawer)
  const project = active(w).find(
    (p) => drawer?.kind === 'project' && p.id === drawer.id,
  )?.id
  return (
    <div className="createGrid">
      <button onClick={() => ui({ dialog: { kind: 'project' } })}>
        <Icon name="folder" />
        <b>新建项目</b>
        <small>选择交付流程</small>
      </button>
      <button onClick={() => ui({ dialog: { kind: 'task', source: project } })}>
        <Icon name="list" />
        <b>新建任务</b>
        <small>安排阶段工作</small>
      </button>
      <button
        onClick={() =>
          ui({ dialog: { kind: 'extraWork', projectId: project } })
        }
      >
        <Icon name="clock" />
        <b>补记工作</b>
        <small>记下临时工作和实际用时</small>
      </button>
      <button
        onClick={() =>
          ui({
            dialog: { kind: 'task', source: project, itemType: 'requirement' },
          })
        }
      >
        <Icon name="layers" />
        <b>新建需求</b>
        <small>记录范围和预期</small>
      </button>
      <button
        onClick={() =>
          ui({ dialog: { kind: 'task', source: project, itemType: 'bug' } })
        }
      >
        <Icon name="flag" />
        <b>登记缺陷</b>
        <small>跟踪问题与修复</small>
      </button>
      <button
        disabled={!active(w).length}
        onClick={() => ui({ dialog: { kind: 'milestone', project } })}
      >
        <Icon name="flag" />
        <b>新建验收节点</b>
        <small>
          {active(w).length ? '约定交付物与通过条件' : '先创建一个在办项目'}
        </small>
      </button>
      <button onClick={() => ui({ dialog: { kind: 'insight', project } })}>
        <Icon name="note" />
        <b>随手记</b>
        <small>记录启发并安排复习</small>
      </button>
      <button onClick={() => ui({ dialog: { kind: 'note' } })}>
        <Icon name="book" />
        <b>新建笔记</b>
        <small>记录评审或会议纪要</small>
      </button>
    </div>
  )
}

export function DeleteProjectDialog({ id }: { id: string }) {
  const w = useWorkspace((s) => s.data),
    project = w.projects.find((p) => p.id === id)
  if (!project) return <p>该项目已删除。</p>
  const busy =
    w.timer.source === id && ['running', 'paused'].includes(w.timer.phase)
  return (
    <>
      <p>
        永久删除「<strong>{project.name}</strong>」？
      </p>
      <p className="help">
        随项目删除 {w.tasks.filter((t) => t.source === id).length} 项任务、
        {project.milestones?.length || 0}{' '}
        个验收节点及该项目的专注记录。项目复盘与简历素材会一起删除，随手记、已存档的报告和独立笔记会保留。项目目录中的原文件和本机副本会保留，可在资料中心单独移除关联。
      </p>
      {busy && <p className="red">当前专注也会结束。</p>}
      <div className="actions">
        <button autoFocus onClick={() => ui({ dialog: null })}>
          取消
        </button>
        <button
          className="danger"
          onClick={() => {
            update((w) => deleteProject(w, id))
            ui({ dialog: null, drawer: null })
            notify('项目已删除')
          }}
        >
          确认删除项目
        </button>
      </div>
    </>
  )
}

export function MilestoneEditor({
  project: initial,
  id,
}: {
  project?: string
  id?: string
}) {
  const w = useWorkspace((s) => s.data),
    projects = active(w)
  const [projectId, setProject] = useState(initial || projects[0]?.id || ''),
    [removing, setRemoving] = useState(false)
  const p = projects.find((p) => p.id === projectId),
    m = p?.milestones?.find((m) => m.id === id)
  const [original] = useState(m)
  const linked = id
    ? w.tasks.filter((t) => t.source === projectId && t.milestoneId === id)
    : []
  const required = needsReview(m, linked.length)
  const [formal, setFormal] = useState(m ? required : true)
  const [result, setResult] = useState(m?.result || 'pending')
  const [record, setRecord] = useState(m?.record || '')
  const [problem, warn] = useState('')
  const [criteria, setCriteria] = useState(m?.criteria || '')
  const [title, setTitle] = useState(m?.title || '')
  const [deliverable, setDeliverable] = useState(m?.deliverable || '')
  const [proposal, setProposal] = useState('')
  function persist(
    change: (items: Milestone[]) => Milestone[],
    removed?: string,
  ) {
    if (!same(original, m))
      return warn('其他设备已修改此节点，请重新打开后核对')
    update((w) => ({
      ...w,
      tasks: removed
        ? w.tasks.map((t) =>
            t.source === projectId && t.milestoneId === removed
              ? { ...t, milestoneId: undefined }
              : t,
          )
        : w.tasks,
      projects: w.projects.map((p) =>
        p.id === projectId && !p.archived
          ? { ...p, milestones: change(p.milestones || []) }
          : p,
      ),
    }))
    ui({ dialog: null, drawer: { kind: 'project', id: projectId } })
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!p || (id && !m)) return
    const f = new FormData(e.currentTarget),
      get = (key: string) => String(f.get(key) || '').trim()
    let node: Milestone
    try {
      node = review(
        m,
        {
          formal: required || formal,
          reviewer: get('reviewer') || undefined,
          followUp: get('followUp') || undefined,
          exception: get('exception') || undefined,
          id: id || crypto.randomUUID(),
          title: get('title'),
          stageId: get('stage') || undefined,
          due: get('due'),
          deliverable: get('deliverable'),
          criteria: get('criteria'),
          result,
          record: get('record'),
        },
        linked,
      )
    } catch (e) {
      return warn(e instanceof Error ? e.message : '请核对验收信息')
    }
    if (!same(original, m))
      return warn('其他设备已修改此节点，请重新打开后核对')
    persist((items) =>
      id ? items.map((n) => (n.id === id ? node : n)) : [...items, node],
    )
    void confirmWrite((w) =>
      same(
        w.projects
          .find((x) => x.id === projectId)
          ?.milestones?.find((n) => n.id === node.id),
        node,
      ),
    ).then(
      () => notify('验收节点已保存'),
      (err: Error) => notify(err.message),
    )
  }
  if (!p || (id && !m)) return <p>当前没有可编辑的项目或节点。</p>
  const stages = projectStages(p)
  return (
    <form onSubmit={submit}>
      <label>
        所属项目
        <select
          value={projectId}
          disabled={!!id}
          onChange={(e) => {
            setProject(e.target.value)
            setProposal('')
          }}
        >
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        验收节点名称
        <input
          autoFocus
          name="title"
          required
          pattern={'.*\\S.*'}
          maxLength={60}
          value={title}
          onChange={(e) => {
            setTitle(e.target.value)
            setProposal('')
          }}
          placeholder="例如：一期核心功能验收"
        />
      </label>
      <div className="two">
        <label>
          所属阶段
          <select
            key={projectId}
            name="stage"
            defaultValue={m ? m.stageId || '' : stages[p.stage]?.id}
          >
            <option value="">项目级节点</option>
            {stages.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          计划验收日
          <input name="due" type="date" required defaultValue={m?.due} />
        </label>
      </div>
      <label>
        交付物
        <input
          name="deliverable"
          required
          pattern={'.*\\S.*'}
          maxLength={150}
          value={deliverable}
          onChange={(e) => {
            setDeliverable(e.target.value)
            setProposal('')
          }}
          placeholder="例如：测试报告、部署包和使用手册"
        />
      </label>
      <label>
        通过条件
        <textarea
          name="criteria"
          maxLength={1500}
          value={criteria}
          onChange={(e) => setCriteria(e.target.value)}
          placeholder="例如：约定用例全部通过，阻断性缺陷清零，客户代表签字"
        />
      </label>
      <Prompt
        key={JSON.stringify([p.id, title, deliverable])}
        label="AI 起草验收条件"
        scope="指令、项目名称、节点名称及交付物"
        instruction="根据用户描述和交付物提出可检验的验收条件。仅输出简短的中文条件清单，不假定工作已完成，不编造验收结论。"
        context={{ project: p.name, node: title, deliverable }}
        placeholder="例如：涵盖部署、回归测试和移交材料"
        reset={() => setProposal('')}
        accept={(text) => setProposal(text.slice(0, 1500))}
      />
      {proposal && (
        <div className="aiProposal">
          <pre>{proposal}</pre>
          <div className="actions">
            <button
              type="button"
              onClick={() => {
                setCriteria(proposal)
                setProposal('')
              }}
            >
              采用条件
            </button>
            <button type="button" onClick={() => setProposal('')}>
              放弃草稿
            </button>
          </div>
        </div>
      )}
      <div className="replanBox">
        <label>
          节点类型
          <select
            value={required || formal ? 'formal' : 'simple'}
            disabled={required}
            onChange={(e) => {
              const value = e.target.value === 'formal'
              setFormal(value)
              if (!value && result === 'conditional') setResult('pending')
              warn('')
            }}
          >
            <option value="formal">正式验收</option>
            <option value="simple">普通提醒</option>
          </select>
        </label>
        {required || formal ? (
          <small>
            通过需填写条件、记录和确认人。关联事项全部完成后，才能正式通过。
          </small>
        ) : (
          <small>用于简单检查，不作为正式验收凭据。</small>
        )}
        {linked.length > 0 && (
          <details open={result === 'accepted' && linked.some((t) => !t.done)}>
            <summary>
              必过事项 · {linked.filter((t) => t.done).length}/{linked.length}{' '}
              完成
            </summary>
            {linked.map((t) => (
              <p key={t.id}>
                {t.done ? '✓ ' : '○ '}
                {t.title}
              </p>
            ))}
          </details>
        )}
        <ReviewHistory node={m} />
      </div>
      <label>
        验收状态
        <select
          name="result"
          value={result}
          onChange={(e) => {
            const value = e.target.value as Milestone['result']
            setResult(value)
            if (m && record === m.record && m.result !== value) setRecord('')
            warn('')
          }}
        >
          {Object.entries(acceptanceStates)
            .filter(([key]) => key !== 'conditional' || required || formal)
            .map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
        </select>
      </label>
      <label>
        验收记录
        <textarea
          name="record"
          maxLength={2000}
          value={record}
          onChange={(e) => setRecord(e.target.value)}
          placeholder="记录评审结论、签字单编号或待整改项"
        />
      </label>
      {(required || formal) && result !== 'pending' && (
        <label>
          确认人
          <input
            name="reviewer"
            maxLength={120}
            defaultValue={m?.reviewer}
            placeholder="本轮验收或整改确认人"
          />
        </label>
      )}
      {result === 'conditional' && (
        <>
          <label>
            放行原因与待补材料
            <textarea
              name="exception"
              maxLength={1200}
              defaultValue={m?.exception}
            />
          </label>
          <label>
            复查日期
            <input
              name="followUp"
              type="date"
              min={dateKey()}
              defaultValue={m?.followUp}
            />
          </label>
          <small>有条件通过仍计入待验收，复查日会进入日程。</small>
        </>
      )}
      {problem && (
        <p role="alert" className="red">
          {problem}
        </p>
      )}
      <div className="actions">
        <button className="primary" type="submit">
          保存节点
        </button>
        <button type="button" onClick={() => ui({ dialog: null })}>
          取消
        </button>
        {m && !removing && (
          <button
            type="button"
            className="link red"
            onClick={() => setRemoving(true)}
          >
            删除节点
          </button>
        )}
      </div>
      {removing && (
        <div className="actions">
          <span>
            删除节点、交付版本和全部验收记录？关联任务和本机文件会保留。
          </span>
          <button type="button" onClick={() => setRemoving(false)}>
            保留节点
          </button>
          <button
            type="button"
            className="danger"
            onClick={() => {
              if (!same(original, m)) return warn('此节点已变更，请重新核对')
              persist((items) => items.filter((n) => n.id !== id), id)
              notify('节点已删除')
            }}
          >
            确认删除节点
          </button>
        </div>
      )}
    </form>
  )
}

export function ProjectCheckpoint({ p }: { p: Project }) {
  const node = nextAcceptance(p)
  const showDelivery =
    !!p.due && !receipt(p) && (!node || p.due <= nodeDate(node))
  return (
    <div className="checkpoint">
      {node && (
        <>
          <button
            className="portfolioLink"
            disabled={p.archived}
            onClick={() =>
              ui({ dialog: { kind: 'milestone', project: p.id, id: node.id } })
            }
          >
            {node.title}
          </button>
          <small
            className={
              node.result === 'revision' || dayGap(nodeDate(node)) < 0
                ? 'red'
                : ''
            }
          >
            {acceptanceStates[node.result]} ·{' '}
            <time dateTime={nodeDate(node)}>{nodeDate(node)}</time>
          </small>
        </>
      )}
      {showDelivery && (
        <>
          <button
            className="portfolioLink"
            disabled={p.archived}
            onClick={() => ui({ drawer: { kind: 'project', id: p.id } })}
          >
            {p.delivery || '项目交付'}
          </button>
          <small className={dayGap(p.due) < 0 ? 'red' : ''}>
            交付 · <time dateTime={p.due}>{p.due}</time>
          </small>
        </>
      )}
      {receipt(p) && <small>{receipt(p)?.day} 已签收</small>}
      {!node && (
        <small>
          {p.milestones?.length ? '验收已全部通过' : '暂无验收节点'}
        </small>
      )}
    </div>
  )
}

export function StagePlan({ p }: { p: Project }) {
  const stages = projectStages(p),
    current = stages[p.stage],
    suggestion = stageSuggestion(current.name)
  return (
    <>
      <div className="flowBox">
        <div className="flowSummary">
          <small>
            当前阶段 · {p.stage + 1} / {stages.length}
          </small>
          <b>{current.name}</b>
        </div>
        {suggestion && <p className="flowHint">{suggestion}</p>}
        {!p.archived && (
          <div className="actions">
            <button onClick={() => openTimeline(p.id)}>甘特时间轴</button>
            {!!stages[p.stage + 1] &&
              p.receipts?.at(-1)?.kind !== 'received' && (
                <button
                  onClick={() =>
                    ui({ dialog: { kind: 'handover', project: p.id } })
                  }
                >
                  阶段收尾
                </button>
              )}
            <button
              onClick={() =>
                ui({
                  dialog: {
                    kind: 'task',
                    source: p.id,
                    stageId: current.id,
                    title: suggestion,
                  },
                })
              }
            >
              ＋ 阶段任务
            </button>
            <button
              onClick={() => ui({ dialog: { kind: 'project', id: p.id } })}
            >
              调整流程
            </button>
          </div>
        )}
        <details>
          <summary>查看全部阶段</summary>
          <ol className="flowSteps">
            {stages.map((s) => (
              <li
                key={s.id}
                aria-current={s.id === current.id ? 'step' : undefined}
              >
                {s.name}
              </li>
            ))}
          </ol>
        </details>
      </div>
    </>
  )
}

export function ProjectMilestones({ p }: { p: Project }) {
  const tasks = useWorkspace((s) => s.data.tasks)
  const stages = projectStages(p)
  const milestones = [...(p.milestones || [])].sort(
    (a, b) =>
      Number(a.result === 'accepted') - Number(b.result === 'accepted') ||
      nodeDate(a).localeCompare(nodeDate(b)),
  )
  return (
    <>
      <div className="subhead">
        <h3>验收节点 · {milestones.length}</h3>
        {!p.archived && (
          <button
            className="link blue"
            onClick={() => ui({ dialog: { kind: 'milestone', project: p.id } })}
          >
            ＋ 验收节点
          </button>
        )}
      </div>
      {milestones.map((m) => (
        <section className="acceptanceNode" key={m.id}>
          <div className="milestoneRow">
            <button
              disabled={p.archived}
              onClick={() =>
                ui({ dialog: { kind: 'milestone', project: p.id, id: m.id } })
              }
            >
              <b>{m.title}</b>
              <small>
                {m.due} ·{' '}
                {stages.find((s) => s.id === m.stageId)?.name || '项目级节点'}
              </small>
              {m.deliverable && <small>交付物 · {m.deliverable}</small>}
              {m.criteria && <small>通过条件 · {m.criteria}</small>}
              {m.record && (
                <small>
                  验收记录 · {m.record} {m.reviewer}
                </small>
              )}
              {m.result === 'conditional' && (
                <small>
                  复查 {m.followUp} · {m.exception}
                </small>
              )}
            </button>
            <span className={'nodeStatus ' + m.result}>
              {acceptanceStates[m.result]}
            </span>
          </div>
          <button
            className="versionLink link blue"
            onClick={() =>
              ui({ dialog: { kind: 'version', project: p.id, node: m.id } })
            }
          >
            交付版本 · {m.versions?.length || 0}
            {m.versions?.at(-1)?.final ? ' · 已定稿' : ''}
          </button>
          <ReviewHistory node={m} />
          <div className="linkedItems">
            {tasks
              .filter((t) => t.source === p.id && t.milestoneId === m.id)
              .map((t) => (
                <button
                  key={t.id}
                  onClick={() => ui({ dialog: { kind: 'task', id: t.id } })}
                >
                  {t.done ? '✓' : '○'} {t.title}
                </button>
              ))}
            {!p.archived && m.result !== 'accepted' && (
              <button
                className="link blue"
                onClick={() =>
                  ui({
                    dialog: {
                      kind: 'task',
                      source: p.id,
                      stageId: m.stageId,
                      milestoneId: m.id,
                      itemType: 'fix',
                    },
                  })
                }
              >
                ＋ 整改任务
              </button>
            )}
          </div>
        </section>
      ))}
      {!milestones.length && <p className="help">可按合同批次分别安排验收。</p>}
    </>
  )
}
