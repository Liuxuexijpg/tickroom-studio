import { useRef, useEffect } from 'react'
import {
  useWorkspace,
  useUI,
  ui,
  toggleFocus,
  update,
  notify,
} from '../store/workspace'
import { ProjectWorkflow } from '../features/work/ProjectActions'
import { nextDeliveryDate, projectStages } from '../domain/workflow'
import { active, nextTask } from '../domain/selectors'
import { goals, rooms, type Room, type Project } from '../domain/model'
import { duration } from '../domain/dates'
import { minutesFor } from '../domain/focus'
import { TaskCheck } from '../features/work/WorkPages'
import { openNote } from '../features/notes/NotesPage'
import { Icon } from './Icon'
import { Status } from './Common'
import { FocusControls } from '../features/studio/FloorPlan'
function ProjectDetails({ p }: { p: Project }) {
  const w = useWorkspace((s) => s.data),
    n = nextTask(w, p)
  return (
    <article className="projectDetails">
      <div className="projectState">
        <Status p={p} />
        <button
          className="link red"
          onClick={() => ui({ dialog: { kind: 'deleteProject', id: p.id } })}
        >
          删除项目
        </button>
      </div>
      {p.block && (
        <p className="risk">
          <b>阻塞原因</b>　{p.block}
        </p>
      )}
      {n && (
        <div className="card">
          <small>下一步任务</small>
          <button
            className="file"
            onClick={() => ui({ dialog: { kind: 'task', id: n.id } })}
          >
            {n.title}
          </button>
        </div>
      )}
      <dl className="detailMeta">
        {[
          ['当前阶段', p.stages[p.stage]],
          ['整体进度', p.progress + '%'],
          ['本周专注', duration(minutesFor(w, p.id, true))],
          ['最近交付日', nextDeliveryDate(p) || '未排期'],
        ].map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <ProjectWorkflow p={p} />
      {p.delivery && (
        <p>
          {p.delivery}　{p.due}
        </p>
      )}
      <div className="subhead">
        <h3>项目任务</h3>
        {!p.archived && (
          <button
            className="link"
            onClick={() => ui({ dialog: { kind: 'task', source: p.id } })}
          >
            ＋ 添加
          </button>
        )}
      </div>
      {w.tasks
        .filter((t) => t.source === p.id)
        .map((t) => (
          <TaskCheck
            key={t.id}
            t={t}
            stage={projectStages(p).find((s) => s.id === t.stageId)?.name}
          />
        ))}
      <div className="actions">
        {p.archived ? (
          <button
            onClick={() => {
              update((w) => ({
                ...w,
                projects: w.projects.map((x) =>
                  x.id === p.id ? { ...x, archived: false } : x,
                ),
              }))
              ui({ drawer: null })
              notify('项目已恢复')
            }}
          >
            恢复项目
          </button>
        ) : (
          <>
            <button className="primary" onClick={() => toggleFocus(p.id)}>
              开始专注
            </button>
            <button
              onClick={() => ui({ dialog: { kind: 'project', id: p.id } })}
            >
              编辑项目
            </button>
            <button
              onClick={() =>
                ui({ dialog: { kind: 'report', type: 'stage', project: p.id } })
              }
            >
              阶段汇报
            </button>
          </>
        )}
      </div>
    </article>
  )
}
export function DetailDrawer() {
  const w = useWorkspace((s) => s.data),
    drawer = useUI((s) => s.drawer),
    close = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!drawer) return
    const el = document.activeElement
    close.current?.focus()
    return () => {
      if (el?.isConnected && 'focus' in el) (el as HTMLElement).focus()
    }
  }, [drawer])
  if (!drawer) return null
  if (drawer.kind === 'project' && !w.projects.some((p) => p.id === drawer.id))
    return null
  const p = w.projects.find((p) => p.id === drawer.id),
    room = drawer.id as Room
  return (
    <aside className="drawer" aria-label="详情">
      <div className="dialogHead">
        <h2>{drawer.kind === 'project' ? p?.name : rooms[room]}</h2>
        <button
          ref={close}
          aria-label="关闭详情"
          onClick={() => ui({ drawer: null })}
        >
          <Icon name="close" />
        </button>
      </div>
      <div className="drawerBody">
        {drawer.kind === 'project' && p ? (
          <ProjectDetails p={p} />
        ) : room === 'work' ? (
          <>
            {active(w).map((p) => (
              <details key={p.id} className="card">
                <summary>
                  {p.name} · {p.progress}%
                </summary>
                <ProjectDetails p={p} />
              </details>
            ))}
            <div className="subhead">
              <h3>工作杂活</h3>
              <button
                onClick={() => ui({ dialog: { kind: 'task', source: 'work' } })}
              >
                ＋ 添加
              </button>
            </div>
            {w.tasks
              .filter((t) => t.source === 'work')
              .map((t) => (
                <TaskCheck t={t} key={t.id} />
              ))}
          </>
        ) : room === 'study' ? (
          w.topics.map((t) => (
            <article className="card" key={t.id}>
              <h3>{t.name}</h3>
              <small>本周学习 {duration(minutesFor(w, t.id, true))}</small>
              {w.tasks
                .filter((x) => x.source === t.id)
                .map((x) => (
                  <TaskCheck t={x} key={x.id} />
                ))}
              <p>
                {t.notes.map((n) => (
                  <button
                    className="link blue"
                    key={n}
                    onClick={() => openNote(n)}
                  >
                    [[{n}]]
                  </button>
                ))}
              </p>
              <div className="actions">
                <button className="primary" onClick={() => toggleFocus(t.id)}>
                  专注学习
                </button>
                <button
                  onClick={() => ui({ dialog: { kind: 'note', topic: t.id } })}
                >
                  ＋ 新笔记
                </button>
              </div>
            </article>
          ))
        ) : room === 'plan' ? (
          goals.map((g) => (
            <article className="card" key={g.name}>
              <h3>
                {g.name} · {g.pct}%
              </h3>
              <progress value={g.pct} max={100} />
              <div className="nodes">
                {g.steps.map((n, i) => (
                  <span key={n} className={i < g.done ? 'on' : ''}>
                    {i < g.done ? '✓ ' : ''}
                    {n}
                  </span>
                ))}
              </div>
            </article>
          ))
        ) : room === 'focus' ? (
          <FocusControls />
        ) : (
          <>
            <p>生活事项只收录在个人全量报告中。</p>
            {w.tasks
              .filter((t) => t.area === 'life')
              .map((t) => (
                <TaskCheck t={t} key={t.id} />
              ))}
            <div className="actions">
              <button
                onClick={() => ui({ dialog: { kind: 'task', source: 'life' } })}
              >
                ＋ 生活小事
              </button>
              <button
                className="primary"
                onClick={() => ui({ mode: 'night', drawer: null })}
              >
                开始晚间复盘
              </button>
            </div>
          </>
        )}
      </div>
    </aside>
  )
}
