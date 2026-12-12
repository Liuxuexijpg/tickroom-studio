import { Panel, Action, Status } from '../../components/Common'
import { Icon } from '../../components/Icon'
import { dayGap, dueLabel } from '../../domain/dates'
import type { Project } from '../../domain/model'
import { nextTask } from '../../domain/selectors'
import { nextDeliveryDate, projectStages } from '../../domain/workflow'
import { navigate, ui, useWorkspace } from '../../store/workspace'

export function ProjectSummary({ projects }: { projects: Project[] }) {
  const w = useWorkspace((s) => s.data)
  return (
    <Panel
      className="homeProjects"
      title={'项目进展 · ' + projects.length}
      action={<Action click={() => navigate('projects')}>项目管理</Action>}
    >
      {!!projects.length && (
        <div className="summaryHead" aria-hidden="true">
          <span>项目 / 当前阶段</span>
          <span>进度</span>
          <span>下一步任务</span>
          <span>最近交付</span>
        </div>
      )}
      {projects.slice(0, 5).map((p) => {
        const task = nextTask(w, p)
        const date = nextDeliveryDate(p),
          gap = dayGap(date)
        const details = () => ui({ drawer: { kind: 'project', id: p.id } })
        return (
          <article key={p.id} className="summaryRow" aria-label={p.name}>
            <button className="summaryName" onClick={details} title={p.name}>
              <span style={{ color: p.color }}>
                <Icon name="folder" />
              </span>
              <div>
                <strong>{p.name}</strong>
                <small>{p.stages[p.stage]}</small>
              </div>
            </button>
            <div className="percent">
              <i>
                <b style={{ width: p.progress + '%', background: p.color }} />
              </i>
              {p.progress}%
            </div>
            <button
              className="summaryNext"
              onClick={() =>
                ui({
                  dialog: task
                    ? { kind: 'task', id: task.id }
                    : {
                        kind: 'task',
                        source: p.id,
                        stageId: projectStages(p)[p.stage].id,
                      },
                })
              }
              title={task?.title}
            >
              <Icon name={task ? 'list' : 'plus'} />
              <span>{task?.title || '新建阶段任务'}</span>
            </button>
            <button className="summaryDue" onClick={details}>
              <Status p={p} />
              <time
                dateTime={date || undefined}
                className={gap < 0 ? 'red' : ''}
              >
                {gap < 0 ? '逾期 ' + -gap + ' 天' : dueLabel(date)}
              </time>
            </button>
          </article>
        )
      })}
      {!projects.length && (
        <div className="portfolioEmpty">
          <p>还没有在办项目</p>
          <button onClick={() => ui({ dialog: { kind: 'project' } })}>
            <Icon name="plus" />
            新建项目
          </button>
        </div>
      )}
      {projects.length > 5 && (
        <button className="more" onClick={() => navigate('projects')}>
          查看全部 {projects.length} 个项目
        </button>
      )}
    </Panel>
  )
}
