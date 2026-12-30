import { HandoffDraft } from './WorkModel'
import { withOperation } from '../../domain/operations'
import { looseSessions } from '../../domain/candidates'
import { useMemo, useState } from 'react'
import { dateKey, offsetDate } from '../../domain/dates'
import type { Dialog, Project, ReturnPoint } from '../../domain/model'
import { same } from '../../domain/cloud'
import { active } from '../../domain/selectors'
import {
  latestReturn,
  newRef,
  projectReturn,
  recordWork,
  saveReturnPoint,
  currentProject,
} from '../../domain/continuity'
import {
  useUI,
  useWorkspace,
  notify,
  ui,
  openDelivery,
  navigate,
  toggleFocus,
} from '../../store/workspace'
import { Icon } from '../../components/Icon'
import { useConfirmedAction } from './commit'

function finish(original: Dialog | null, text: string) {
  if (useUI.getState().dialog === original) ui({ dialog: null })
  notify(text + (useWorkspace.getState().preview ? ' · 仅示例' : ''))
}

export function ExtraWork(props: Extract<Dialog, { kind: 'extraWork' }>) {
  const w = useWorkspace((s) => s.data)
  const [ref] = useState(() => props.session || newRef())
  const [source, choose] = useState(props.projectId || 'work')
  const [taskId, attach] = useState('')
  const [expanded, expand] = useState(!!props.minutes)
  const [title, name] = useState(props.title || '')
  const [summary, write] = useState('')
  const [day, changeDay] = useState(props.day || dateKey())
  const [minutes, duration] = useState(
    props.minutes ? String(props.minutes) : '',
  )
  const [done, complete] = useState(true)
  const job = useConfirmedAction()
  const tasks = w.tasks.filter(
    (t) =>
      t.source === source &&
      t.area === 'work' &&
      !t.done &&
      t.status !== 'waiting',
  )
  const linked = tasks.find((t) => t.id === taskId)
  return (
    <form
      className="continuityForm"
      data-unsaved={
        !!(
          title ||
          summary ||
          taskId ||
          job.busy ||
          (minutes && minutes !== String(props.minutes))
        )
      }
      onSubmit={(e) => {
        e.preventDefault()
        const dialog = useUI.getState().dialog
        void job.submit(
          (data) => {
            if (
              props.session &&
              !looseSessions(data, day).some((r) => r.ref === ref)
            )
              throw Error('这段专注已处理或发生变化，请重新打开。')
            const result = recordWork(
              data,
              {
                title: linked?.title.slice(0, 100) || title.trim(),
                source,
                taskId: taskId || undefined,
                summary: summary.trim().replace(/[\r\n]+/g, ' ') || undefined,
                day,
                minutes: minutes ? Number(minutes) : undefined,
                mark: done ? 'done' : 'doing',
              },
              ref,
              'manual',
            )
            return {
              data: result,
              matches: (next) =>
                next.tasks.some((t) =>
                  t.workLog?.some((l) => l.refs.includes(ref) && l.day === day),
                ),
            }
          },
          () => finish(dialog, '工作已补记 · 会计入对应日报与周报'),
        )
      }}
    >
      <fieldset disabled={job.busy}>
        <label>
          刚才做了什么？
          <input
            autoFocus
            autoComplete="off"
            name="extraTitle"
            value={linked?.title || title}
            disabled={!!linked}
            onChange={(e) => name(e.target.value)}
            placeholder="例如，协助现场排查扫码异常"
            required
            maxLength={100}
          />
        </label>
        {props.session && (
          <small>
            根据这段未关联任务的专注预填用时，可手动调整。它只会被统计一次。
          </small>
        )}
        <div className="workChips">
          <button
            type="button"
            aria-pressed={done}
            onClick={() => complete(true)}
          >
            已完成
          </button>
          <button
            type="button"
            aria-pressed={!done}
            onClick={() => complete(false)}
          >
            还在进行
          </button>
        </div>
        <div className="continuityPair">
          <label>
            归属
            <select
              value={source}
              onChange={(e) => {
                choose(e.target.value)
                attach('')
              }}
            >
              <option value="work">工作杂活</option>
              {active(w).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            实际日期
            <input
              type="date"
              disabled={!!props.session}
              min={offsetDate(-30)}
              max={dateKey()}
              required
              value={day}
              onChange={(e) => changeDay(e.target.value)}
            />
          </label>
        </div>
        <details open={expanded} onToggle={(e) => expand(e.currentTarget.open)}>
          <summary>关联已有任务、用时和成果</summary>
          <label>
            关联任务
            <select value={taskId} onChange={(e) => attach(e.target.value)}>
              <option value="">新建一条工作记录</option>
              {tasks.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>
          </label>
          <label>
            实际用时（分钟）
            <input
              type="number"
              min="1"
              max="1440"
              value={minutes}
              placeholder="选填，不会增加专注时长"
              onChange={(e) => duration(e.target.value)}
            />
          </label>
          <label>
            成果或下一步
            <textarea
              rows={2}
              maxLength={500}
              value={summary}
              onChange={(e) => write(e.target.value)}
              placeholder="留给明天的自己，也会出现在报告里"
            />
          </label>
        </details>
        <small>
          {linked
            ? '会更新关联任务并保留原截止日。完成时会结束相关专注，并按原规则生成下一次重复任务。'
            : '直接进入任务清单和报告素材，已经归档的报告保持原样。'}
        </small>
      </fieldset>
      {job.error && (
        <p role="alert" className="red">
          {job.error}
        </p>
      )}
      <div className="actions">
        <button type="submit" disabled={job.sending} className="primary">
          {job.sending
            ? '保存中…'
            : job.waiting
              ? '重新确认保存结果'
              : '保存补记'}
        </button>
      </div>
    </form>
  )
}

export function HandoffEditor({
  projectId,
  taskId,
}: Extract<Dialog, { kind: 'returnPoint' }>) {
  const w = useWorkspace((s) => s.data)
  const p = w.projects.find((p) => p.id === projectId)
  const [fromModel, markModel] = useState(false)
  const [original] = useState(() => p?.returnPoint)
  const [hint] = useState(() => (p ? projectReturn(w, p) : undefined))
  const [text, write] = useState(original?.text || hint?.text || '')
  const [next, plan] = useState(original?.next || '')
  const [task, select] = useState(taskId || hint?.task?.id || '')
  const [note, link] = useState(hint?.note || '')
  const [milestone, node] = useState(hint?.milestone?.id || '')
  const [dirty, touch] = useState(false)
  const [clearing, clear] = useState(false)
  const job = useConfirmedAction()
  if (!p || p.archived) return <p>请先恢复在办项目。</p>
  const notes = Object.keys(w.notes).filter(
    (name) => w.noteLinks?.[name]?.projectId === projectId,
  )
  function save(remove: boolean) {
    const dialog = useUI.getState().dialog
    const ref = crypto.randomUUID()
    const point: ReturnPoint | undefined = remove
      ? undefined
      : {
          by: fromModel ? 'model' : undefined,
          text: text.trim(),
          next: next.trim(),
          taskId: task || undefined,
          note: note || undefined,
          milestoneId: milestone || undefined,
          at: Date.now(),
        }
    void job.submit(
      (data) => {
        if (!same(currentProject(data, projectId).returnPoint, original))
          throw Error('项目现场已变化，请重新打开核对。')
        const changed = saveReturnPoint(data, projectId, point)
        return {
          data:
            point && fromModel
              ? withOperation(
                  data,
                  changed,
                  'model',
                  ref,
                  '记录现场 · ' + (p?.name || ''),
                  Date.now(),
                )
              : changed,
          matches: (now) =>
            (!point || !fromModel || !!now.operations?.[ref]) &&
            same(
              now.projects.find((e) => e.id === projectId)?.returnPoint,
              point,
            ),
        }
      },
      () =>
        finish(
          dialog,
          remove
            ? '已移除手写现场，原任务和专注记录保留'
            : '已记下现场，下次可从首页继续',
        ),
    )
  }
  return (
    <form
      className="continuityForm"
      data-unsaved={dirty || job.busy}
      onChange={() => touch(true)}
      onSubmit={(e) => {
        e.preventDefault()
        save(job.waiting ? clearing : false)
      }}
    >
      <fieldset disabled={job.busy}>
        <b>
          {p.name} · {p.stages[p.stage]}
        </b>
        <HandoffDraft
          project={p}
          apply={(saved, action) => {
            write(saved)
            plan(action)
            touch(true)
            markModel(true)
          }}
        />
        <label>
          上次停在
          <textarea
            autoFocus
            value={text}
            onChange={(e) => write(e.target.value)}
            maxLength={500}
            required
            rows={3}
            placeholder="已经完成了什么？卡在哪一步？"
          />
        </label>
        <label>
          回来先做什么
          <input
            maxLength={280}
            value={next}
            onChange={(e) => plan(e.target.value)}
            placeholder="例如，拿到样例后先复测重复回执"
          />
        </label>
        <label>
          回到任务
          <select value={task} onChange={(e) => select(e.target.value)}>
            <option value="">只记项目进度</option>
            {w.tasks
              .filter((t) => t.source === projectId)
              .map((t) => (
                <option key={t.id} value={t.id}>
                  {t.done ? '已完成 · ' : ''}
                  {t.title}
                </option>
              ))}
          </select>
        </label>
        {!!(notes.length || p.milestones?.length) && (
          <div className="continuityPair">
            {!!notes.length && (
              <label>
                关联笔记
                <select value={note} onChange={(e) => link(e.target.value)}>
                  <option value="">不关联</option>
                  {notes.map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </label>
            )}
            {!!p.milestones?.length && (
              <label>
                验收节点
                <select
                  value={milestone}
                  onChange={(e) => node(e.target.value)}
                >
                  <option value="">不关联</option>
                  {p.milestones.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.title}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}
      </fieldset>
      {job.error && (
        <p role="alert" className="red">
          {job.error}
        </p>
      )}
      <div className="actions">
        <button type="submit" className="primary" disabled={job.sending}>
          {job.sending
            ? '保存中…'
            : job.waiting
              ? '重新确认保存结果'
              : '保存工作现场'}
        </button>
        {original && (
          <button
            type="button"
            disabled={job.busy}
            onClick={() => {
              if (
                confirm('清除本项目手写的工作现场？任务、专注和笔记仍保留。')
              ) {
                clear(true)
                save(true)
              }
            }}
          >
            清除手写记录
          </button>
        )}
      </div>
    </form>
  )
}

export function FocusHints({ day }: { day: string }) {
  const w = useWorkspace((s) => s.data)
  const hints = useMemo(() => looseSessions(w, day), [w, day])
  if (!hints.length) return null
  return (
    <details className="focusHints">
      <summary>有 {hints.length} 段专注没关联任务 · 查看并补记</summary>
      {hints.map((h) => (
        <button
          key={h.ref}
          onClick={() =>
            ui({
              dialog: {
                kind: 'extraWork',
                session: h.ref,
                projectId: h.source,
                minutes: h.minutes,
                day,
              },
            })
          }
        >
          <span>
            {h.time} · {h.project}
          </span>
          <b>{h.minutes} 分钟　补记</b>
        </button>
      ))}
    </details>
  )
}
export function ContinueProject({ project }: { project?: Project }) {
  const w = useWorkspace((s) => s.data)
  const last = useMemo(
    () => (project ? projectReturn(w, project) : latestReturn(w)),
    [w, project],
  )
  const p = project || last?.project
  if (!p || p.archived) return null
  const edit = () => ui({ dialog: { kind: 'returnPoint', projectId: p.id } })
  if (!last)
    return (
      <div className="emptyHandoff">
        <button className="link blue" onClick={edit}>
          ＋ 记下工作现场
        </button>
        <button
          className="link"
          onClick={() => ui({ dialog: { kind: 'extraWork', projectId: p.id } })}
        >
          补记工作
        </button>
      </div>
    )
  const { task, milestone, note } = last
  const canRun =
    task &&
    !task.done &&
    task.status !== 'waiting' &&
    !['running', 'paused'].includes(w.timer.phase)
  const links = (
    <>
      <p>{last.text}</p>
      {last.next && (
        <p>
          <b>回来先做</b>　{last.next}
        </p>
      )}
      {last.newer && <small>后续进展 · {last.newer.text}</small>}
      {task && (
        <small>
          {task.done
            ? '关联任务已完成'
            : task.status === 'waiting'
              ? '等待中'
              : '关联任务'}{' '}
          · {task.title}
        </small>
      )}
      <div className="actions">
        {canRun && (
          <button
            className="primary"
            onClick={() => toggleFocus(p.id, task.id)}
          >
            继续专注
          </button>
        )}
        {task && (
          <button onClick={() => ui({ dialog: { kind: 'task', id: task.id } })}>
            打开任务
          </button>
        )}
        {note && (
          <button
            onClick={() => {
              navigate('notes')
              ui({ library: 'internal', note })
            }}
          >
            回到笔记
          </button>
        )}
        {milestone && (
          <button
            onClick={() =>
              openDelivery({ id: p.id, milestoneId: milestone.id })
            }
          >
            打开验收
          </button>
        )}
        <button onClick={edit}>更新现场</button>
        {project && (
          <button
            onClick={() =>
              ui({ dialog: { kind: 'extraWork', projectId: p.id } })
            }
          >
            补记工作
          </button>
        )}
        {!project && (
          <button onClick={() => ui({ drawer: { kind: 'project', id: p.id } })}>
            查看项目
          </button>
        )}
      </div>
    </>
  )
  const when = new Date(last.at).toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
  if (project)
    return (
      <section className="detailSection handoffNote">
        <div className="subhead">
          <h3>上次停在</h3>
          <small>{when}</small>
        </div>
        {links}
      </section>
    )
  return (
    <details className="returnStrip">
      <summary>
        <Icon name="clock" />
        <span>
          <b>接着上次 · {p.name}</b>
          <small>{last.next || last.text}</small>
        </span>
        <Icon name="chev" />
      </summary>
      <div>
        <small>
          {when} ·{' '}
          {last.manual
            ? last.project.returnPoint?.by
              ? '已确认助手记录'
              : '已记现场'
            : '根据工作记录'}
        </small>
        {links}
      </div>
    </details>
  )
}
