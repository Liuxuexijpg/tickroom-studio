import { useEffect, useRef, useState } from 'react'
import type { Project, Task } from '../../domain/model'
import { acceptanceStates } from '../../domain/model'
import { receipt } from '../../domain/delivery'
import { projectStages } from '../../domain/workflow'
import { changePin, saveTemplate, closeStage } from '../../domain/projectFlow'
import {
  notify,
  update,
  useWorkspace,
  ui,
  confirmWrite,
} from '../../store/workspace'
import { useConfirmedAction } from '../worklog/commit'
import { DependencyImpact } from './Dependencies'

export function PinProject({ p }: { p: Project }) {
  if (p.archived) return null
  return (
    <button
      type="button"
      aria-pressed={!!p.pinned}
      className="pinProject"
      onClick={() => {
        const enabled = !p.pinned
        try {
          update((w) => changePin(w, p.id, enabled))
          void confirmWrite((w) =>
            w.projects.some((x) => x.id === p.id && !!x.pinned === enabled),
          ).then(
            () => notify(enabled ? '已在首页置顶' : '已取消重点'),
            () => notify('请核对重点项目的同步结果'),
          )
        } catch (err) {
          notify(err instanceof Error ? err.message : '请重新核对。')
        }
      }}
    >
      {p.pinned ? '★ 取消重点' : '☆ 设为重点'}
    </button>
  )
}
export function TemplateMaker({ p }: { p: Project }) {
  const [name, edit] = useState('')
  const templates = useWorkspace((s) => s.data.templates)
  const [removing, ask] = useState('')
  const job = useConfirmedAction()
  function save() {
    const id = 'custom-' + crypto.randomUUID()
    void job.submit(
      (w) => ({
        data: saveTemplate(w, id, name, p.stages),
        matches: (s) => !!s.templates?.[id],
      }),
      () => {
        edit('')
        notify('新建项目时可在流程模板中选择')
      },
    )
  }
  return (
    <details className="templateMaker">
      <summary>保存为流程模板</summary>
      <p>
        只保存 {p.stages.length}{' '}
        个阶段的名称和顺序，任务、客户记录和排期都留在原项目。
      </p>
      <div className="dayOps">
        <input
          aria-label="新模板名称"
          placeholder="例如 · 信息化建设交付"
          value={name}
          maxLength={60}
          onChange={(e) => edit(e.target.value)}
        />
        <button
          className="blue"
          disabled={job.sending || !name.trim()}
          onClick={save}
        >
          保存模板
        </button>
      </div>
      {Object.entries(templates || {}).map(([id, t]) => (
        <div className="dayOps" key={id}>
          <span>
            {t.name} · {t.stages.length} 个阶段
          </span>
          {removing === id ? (
            <>
              <button disabled={job.busy} onClick={() => ask('')}>
                取消
              </button>
              <button
                className="red"
                disabled={job.sending}
                onClick={() =>
                  void job.submit(
                    (w) => {
                      const templates = { ...w.templates }
                      if (templates[id]?.name !== t.name)
                        throw Error('模板已变化，请重新核对。')
                      delete templates[id]
                      return {
                        data: { ...w, templates },
                        matches: (s) => !s.templates?.[id],
                      }
                    },
                    () => {
                      ask('')
                      notify('已删除模板，原项目保留')
                    },
                  )
                }
              >
                确认移除
              </button>
            </>
          ) : (
            <button
              className="link"
              disabled={job.busy}
              onClick={() => ask(id)}
            >
              移除模板
            </button>
          )}
        </div>
      ))}
      {job.error && (
        <p className="red" role="alert">
          {job.error}
        </p>
      )}
    </details>
  )
}
export function PlanTree({ p, focus }: { p: Project; focus?: string }) {
  const aim = useRef<HTMLElement>(null)
  useEffect(() => {
    if (focus) aim.current?.scrollIntoView({ block: 'nearest' })
  }, [focus])
  const w = useWorkspace((s) => s.data)
  const stages = projectStages(p)
  const all = w.tasks.filter((t) => t.source === p.id)
  const nodes = p.milestones || []
  const stageIds = new Set(stages.map((s) => s.id))
  const [opened, toggle] = useState(
    () => new Set([focus || stages[p.stage].id]),
  )
  const [unresolved, only] = useState(false)
  const [prior, showPrior] = useState(!!focus)
  const [q, search] = useState('')
  const query = q.trim().toLowerCase()
  const matches = (s: string) => s.toLowerCase().includes(query)
  function item(t: Task) {
    const remaining = (t.dependsOn || []).filter(
      (id) => !w.tasks.find((x) => x.id === id)?.done,
    )
    return (
      <button
        key={t.id}
        className={'branchTask ' + (t.done ? 'treeDone' : '')}
        disabled={p.archived}
        onClick={() => ui({ dialog: { kind: 'task', id: t.id } })}
      >
        <span>{t.done ? '✓' : t.status === 'waiting' ? '◷' : '○'}</span>
        <b>
          {t.title}
          {remaining.length > 0 && <small>等待 {remaining.length} 项</small>}
        </b>
        <small>
          {t.done
            ? '已完成'
            : t.status === 'waiting'
              ? '等待中'
              : t.due.slice(5)}
        </small>
      </button>
    )
  }
  const groups = [...stages, { id: '', name: '项目通用' }]
  const priorIds = new Set(stages.slice(0, p.stage).map((s) => s.id))
  const carry =
    all.filter((t) => !t.done && priorIds.has(t.stageId || '')).length +
    nodes.filter(
      (n) => n.result !== 'accepted' && priorIds.has(n.stageId || ''),
    ).length
  const condensed = p.stage >= 3 && !query && !unresolved && opened.size <= 1
  return (
    <section className="planTree">
      <header>
        <h3>
          {p.name} · {p.stage + 1}/{stages.length}
        </h3>
      </header>
      <DependencyImpact project={p} />
      <div className="dayOps">
        <input
          type="search"
          value={q}
          aria-label="搜索项目结构"
          placeholder="阶段、任务或交付节点"
          onChange={(e) => search(e.target.value)}
        />
        <button aria-pressed={unresolved} onClick={() => only(!unresolved)}>
          只看遗留
        </button>
        <button
          onClick={() => {
            showPrior(false)
            toggle(
              opened.size > 1
                ? new Set([stages[p.stage].id])
                : new Set(groups.map((x) => x.id)),
            )
          }}
        >
          {opened.size > 1 ? '收起其他' : '全部展开'}
        </button>
      </div>
      {condensed && (
        <button
          className="priorStages"
          aria-expanded={prior}
          onClick={() => showPrior(!prior)}
        >
          <span>
            {prior ? '收起' : '展开'}前 {p.stage} 个阶段
          </span>
          <span>
            {carry ? carry + ' 项遗留' : '无遗留'} {prior ? '⌃' : '⌄'}
          </span>
        </button>
      )}
      <div className="treeTrunk">
        {groups.map((stage, i) => {
          if (i < p.stage && condensed && !prior) return null
          const inside = (s?: string) =>
            stage.id ? s === stage.id : !stageIds.has(s || '')
          const tasks = all.filter((t) => inside(t.stageId))
          const events = nodes.filter((n) => inside(n.stageId))
          const showAll = matches(stage.name)
          const list = tasks.filter(
            (t) => (!unresolved || !t.done) && (showAll || matches(t.title)),
          )
          const gates = events.filter(
            (n) =>
              (!unresolved || n.result !== 'accepted') &&
              (showAll || matches(n.title)),
          )
          if (
            !list.length &&
            !gates.length &&
            (unresolved || !showAll || !stage.id)
          )
            return null
          const plan = p.stagePlans?.[stage.id]
          const current = i === p.stage
          const show = opened.has(stage.id) || !!query
          return (
            <article
              ref={stage.id === focus ? aim : null}
              key={stage.id}
              className={current ? 'liveStage' : ''}
            >
              <button
                className="treeHead"
                aria-expanded={show}
                onClick={() => {
                  const copy = new Set(opened)
                  if (show) copy.delete(stage.id)
                  else copy.add(stage.id)
                  toggle(copy)
                }}
              >
                <em>{stage.id ? String(i + 1).padStart(2, '0') : '·'}</em>
                <span>
                  <b>
                    {stage.name}
                    {current && ' · 当前'}
                  </b>
                  <small>
                    {plan
                      ? plan.start.slice(5) + ' 至 ' + plan.end.slice(5) + ' · '
                      : ''}
                    {tasks.filter((t) => t.done).length}/{tasks.length} 完成 ·{' '}
                    {events.length} 节点
                  </small>
                </span>
                <span>{show ? '−' : '＋'}</span>
              </button>
              {show && (
                <div className="treeBranch">
                  {gates.map((n) => (
                    <button
                      key={n.id}
                      className="branchNode"
                      onClick={() =>
                        ui({
                          dialog: {
                            kind: 'version',
                            project: p.id,
                            node: n.id,
                          },
                        })
                      }
                    >
                      ◇ {n.title} · {acceptanceStates[n.result]}
                      <small>{n.versions?.length || 0} 版</small>
                    </button>
                  ))}
                  {list.map(item)}
                  {!p.archived && (
                    <div className="dayOps">
                      <button
                        className="link blue"
                        onClick={() =>
                          ui({
                            dialog: {
                              kind: 'task',
                              source: p.id,
                              stageId: stage.id,
                            },
                          })
                        }
                      >
                        ＋ 添加事项
                      </button>
                      {!!stage.id && (
                        <button
                          className="link"
                          onClick={() =>
                            ui({
                              dialog: {
                                kind: 'stagePlan',
                                projectId: p.id,
                                stageId: stage.id,
                              },
                            })
                          }
                        >
                          阶段排期
                        </button>
                      )}
                      {current && stages[p.stage + 1] && !receipt(p) && (
                        <button
                          className="link blue"
                          onClick={() =>
                            ui({ dialog: { kind: 'handover', project: p.id } })
                          }
                        >
                          阶段收尾
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </article>
          )
        })}
      </div>
      <TemplateMaker p={p} />
      {(p.handovers || [])
        .slice()
        .reverse()
        .map((x, i) => (
          <details key={i} className="handoffLog">
            <summary>
              {x.day} · {x.from} → {x.to}
            </summary>
            <p>{x.summary}</p>
            <small>
              移交 {x.moved.length} 项 · {x.moved.join('、') || '无'}
            </small>
          </details>
        ))}
    </section>
  )
}
export function CloseStage({ project }: { project: string }) {
  const [base] = useState(() => useWorkspace.getState().data)
  const [chosen, select] = useState<string[]>([])
  const [summary, write] = useState('')
  const job = useConfirmedAction()
  const p = base.projects.find((x) => x.id === project)
  if (!p || !p.stages[p.stage + 1]) return <p>当前阶段无法移交。</p>
  const stages = projectStages(p),
    phase = stages[p.stage],
    next = stages[p.stage + 1]
  const open = base.tasks.filter(
    (t) => t.source === p.id && t.stageId === phase.id && !t.done,
  )
  const pending =
    p.milestones?.filter(
      (n) => n.stageId === phase.id && n.result !== 'accepted',
    ) || []
  return (
    <form
      className="finishStage"
      data-unsaved={!!chosen.length || !!summary || job.busy}
      onSubmit={(e) => {
        e.preventDefault()
        void job.submit(
          (w) => closeStage(w, p, open, chosen, summary),
          () => {
            ui({ dialog: null })
            notify('已进入' + next.name + '，原交付与节点保留')
          },
        )
      }}
    >
      <h3>
        {phase.name} → {next.name}
      </h3>
      <p>
        只移交勾选的遗留任务。原截止日、前置关系和必过节点会保留。此操作不会修改进度百分比或代替验收。
      </p>
      {!!pending.length && (
        <p className="red">
          尚待验收或整改 · {pending.map((n) => n.title).join('、')}
        </p>
      )}
      <fieldset disabled={job.busy}>
        <div className="relationList">
          {open.map((t) => (
            <label key={t.id}>
              <input
                type="checkbox"
                checked={chosen.includes(t.id)}
                onChange={(e) =>
                  select(
                    e.target.checked
                      ? [...chosen, t.id]
                      : chosen.filter((id) => id !== t.id),
                  )
                }
              />
              <span>
                {t.title}
                <small>{t.due}</small>
              </span>
            </label>
          ))}
        </div>
        <label>
          阶段总结
          <textarea
            maxLength={1600}
            rows={4}
            required
            value={summary}
            onChange={(e) => write(e.target.value)}
            placeholder="完成了什么、尚存的风险和下一阶段的第一步"
          />
        </label>
      </fieldset>
      {job.error && <p className="red">{job.error}</p>}
      <button className="primary" disabled={job.sending || !summary.trim()}>
        {job.waiting
          ? '核对保存结果'
          : '移交 ' + chosen.length + ' 项并进入' + next.name}
      </button>
    </form>
  )
}
