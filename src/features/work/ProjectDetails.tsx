import { openNote } from '../notes/NotesPage'
import { useState } from 'react'
import { TaskFocus } from '../../components/TaskFocus'
import { Icon } from '../../components/Icon'
import { Status } from '../../components/Common'
import { duration } from '../../domain/dates'
import { minutesFor } from '../../domain/focus'
import { nextTask, taskOrder } from '../../domain/selectors'
import { projectStages, stageName } from '../../domain/workflow'
import { statusLabels, type Project } from '../../domain/model'
import {
  useWorkspace,
  ui,
  update,
  notify,
  toggleFocus,
} from '../../store/workspace'
import { TaskCheck } from './WorkPages'
import {
  StagePlan,
  ProjectMilestones,
  ProjectCheckpoint,
} from './ProjectActions'

export function ProjectDetails({ p }: { p: Project }) {
  const w = useWorkspace((s) => s.data)
  const [tab, setTab] = useState<'overview' | 'tasks' | 'acceptance'>(
    'overview',
  )
  const stages = projectStages(p)
  const current = stages[p.stage]
  const stageIds = new Set(stages.map((s) => s.id))
  const tasks = w.tasks
    .filter((t) => t.source === p.id)
    .sort((a, b) => Number(a.done) - Number(b.done) || taskOrder(a, b))
  const groups = [
    current,
    { id: '', name: '项目通用' },
    ...stages.filter((s) => s.id !== current.id),
  ]
  const next = nextTask(w, p)
  const nodes = p.milestones || []
  const edit = () => ui({ dialog: { kind: 'project', id: p.id } })
  const addTask = (ai = false) =>
    ui({ dialog: { kind: 'task', source: p.id, stageId: current.id, ai } })
  return (
    <article className="projectDetails">
      <div className="projectState">
        <Status p={p} />
        <small>本周专注 {duration(minutesFor(w, p.id, true))}</small>
      </div>
      <div className="detailSwitcher" aria-label="项目详情视图">
        <button
          aria-pressed={tab === 'overview'}
          onClick={() => setTab('overview')}
        >
          概览
        </button>
        <button aria-pressed={tab === 'tasks'} onClick={() => setTab('tasks')}>
          任务 {tasks.filter((t) => t.done).length}/{tasks.length}
        </button>
        <button
          aria-pressed={tab === 'acceptance'}
          onClick={() => setTab('acceptance')}
        >
          验收 {nodes.filter((m) => m.result === 'accepted').length}/
          {nodes.length}
        </button>
      </div>
      {tab === 'overview' && (
        <>
          <StagePlan p={p} />
          <div className="detailProgress">
            <small>整体进度</small>
            <i>
              <i
                style={{ width: p.progress + '%', backgroundColor: p.color }}
              />
            </i>
            <b>{p.progress}%</b>
          </div>
          <section className={'detailSection' + (p.block ? ' issue' : '')}>
            <div className="subhead">
              <h3>阻塞原因</h3>
              {!p.archived && (
                <button className="link" onClick={edit}>
                  {p.block ? '更新阻塞' : '记录阻塞'}
                </button>
              )}
            </div>
            <p>{p.block || '暂无阻塞'}</p>
          </section>
          <section className="detailSection">
            <h3>下一步任务</h3>
            {next ? (
              <>
                <button
                  className="portfolioLink"
                  onClick={() => ui({ dialog: { kind: 'task', id: next.id } })}
                >
                  {next.title}
                  <Icon name="chev" />
                </button>
                {!p.archived && <TaskFocus task={next} />}
                <small>
                  {stageName(p, next.stageId) || '项目通用'} ·{' '}
                  {statusLabels[next.status]}
                </small>
              </>
            ) : (
              <p>
                {tasks.some((t) => !t.done)
                  ? '剩余任务均在等待'
                  : '暂无待执行任务'}
              </p>
            )}
          </section>
          <section className="detailSection">
            <div className="subhead">
              <h3>最近验收 / 交付</h3>
              {!p.archived && (
                <button
                  className="link blue"
                  onClick={() =>
                    ui({ dialog: { kind: 'milestone', project: p.id } })
                  }
                >
                  ＋ 验收节点
                </button>
              )}
            </div>
            <ProjectCheckpoint p={p} />
          </section>
        </>
      )}
      {tab === 'tasks' && (
        <>
          {!p.archived && (
            <div className="actions">
              <button className="primary" onClick={() => addTask()}>
                ＋ 阶段任务
              </button>
              <button onClick={() => addTask(true)}>
                <Icon name="spark" />
                AI 起草任务
              </button>
            </div>
          )}
          {!tasks.length && <p className="empty">项目还没有任务。</p>}
          {groups.map((group) => {
            const list = tasks.filter((t) =>
              group.id
                ? t.stageId === group.id
                : !stageIds.has(t.stageId || ''),
            )
            return (
              list.length > 0 && (
                <section className="detailSection" key={group.id}>
                  <h3>
                    {group.name}
                    {group.id === current.id && <small> · 当前阶段</small>}
                  </h3>
                  {list.map((t) => (
                    <TaskCheck key={t.id} t={t} archived={p.archived} />
                  ))}
                </section>
              )
            )
          })}
        </>
      )}
      {tab === 'acceptance' && (
        <>
          <ProjectMilestones p={p} />
          {p.delivery && (
            <section className="detailSection">
              <h3>项目交付</h3>
              <p>{p.delivery}</p>
              <time>{p.due}</time>
            </section>
          )}
        </>
      )}
      {tab === 'overview' &&
        Object.entries(w.noteLinks || {}).some(
          ([name, link]) =>
            link.projectId === p.id && Object.hasOwn(w.notes, name),
        ) && (
          <section className="detailSection">
            <h3>项目资料</h3>
            <div className="linkedItems">
              {Object.entries(w.noteLinks || {})
                .filter(
                  ([name, link]) =>
                    link.projectId === p.id && Object.hasOwn(w.notes, name),
                )
                .map(([name]) => (
                  <button key={name} onClick={() => openNote(name)}>
                    {name}
                  </button>
                ))}
            </div>
          </section>
        )}
      <footer className="detailFooter">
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
            <button onClick={edit}>编辑项目</button>
            <button onClick={() => toggleFocus(p.id)}>开始专注</button>
            <button
              onClick={() =>
                ui({ dialog: { kind: 'report', type: 'stage', project: p.id } })
              }
            >
              阶段汇报
            </button>
          </>
        )}
        <button
          className="link red"
          onClick={() => ui({ dialog: { kind: 'deleteProject', id: p.id } })}
        >
          删除项目
        </button>
      </footer>
    </article>
  )
}
