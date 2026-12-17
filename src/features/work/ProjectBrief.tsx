import { dateKey, dayGap } from '../../domain/dates'
import { acceptanceStates, type Project } from '../../domain/model'
import { projectFacts, projectStep } from '../../domain/selectors'
import { waitSummary } from '../../domain/waiting'
import { openDelivery, ui, useWorkspace } from '../../store/workspace'
import { Icon } from '../../components/Icon'
import { DueFollowUps } from './Waiting'

type Step = ReturnType<typeof projectStep>
export function openStep(p: Project, step: Step) {
  if (p.archived) return ui({ drawer: { kind: 'project', id: p.id } })
  const task = step.task || step.follow
  if (task)
    return ui({
      dialog: {
        kind: 'task',
        id: task.id,
        enterWaiting: !!step.follow && !step.task,
      },
    })
  if (step.waiting.length)
    return ui({ dialog: { kind: 'waiting', project: p.id } })
  if (step.gate) return openDelivery({ id: p.id, milestoneId: step.gate.id })
  ui({ drawer: { kind: 'project', id: p.id } })
}
export function StepLink({ p, step }: { p: Project; step: Step }) {
  return (
    <button className="portfolioLink" onClick={() => openStep(p, step)}>
      {step.title}
    </button>
  )
}
export function ProgressSources({
  p,
  show,
}: {
  p: Project
  show?: (tab: 'tasks' | 'acceptance') => void
}) {
  const w = useWorkspace((s) => s.data)
  const facts = projectFacts(w, p)
  const details = () => ui({ drawer: { kind: 'project', id: p.id } })
  return (
    <div className="factStrip">
      <button
        disabled={p.archived}
        onClick={() => ui({ dialog: { kind: 'project', id: p.id } })}
      >
        <span>手填进度</span>
        <b>{facts.manual}</b>
      </button>
      <button onClick={() => (show ? show('tasks') : details())}>
        <span>当前阶段</span>
        <b>{facts.stage}</b>
      </button>
      <button onClick={() => (show ? show('acceptance') : details())}>
        <span>验收通过</span>
        <b>{facts.accepted}</b>
      </button>
    </div>
  )
}

export function ProjectBrief({
  p,
  today = dateKey(),
}: {
  p?: Project
  today?: string
}) {
  const w = useWorkspace((s) => s.data)
  if (!p) return <DueFollowUps today={today} />
  const step = projectStep(w, p, today)
  const { node, task, waiting } = step
  const date = node?.due || p.due
  const gap = dayGap(date, today)
  const first = waiting[0]
  const details = () => ui({ drawer: { kind: 'project', id: p.id } })
  return (
    <>
      <section className="projectBrief">
        <div className="briefHeader">
          <button className="link" onClick={details}>
            {p.name}
            <Icon name="chev" />
          </button>
          <small>{step.current.name}</small>
        </div>
        {date && (
          <button
            className={
              'briefNode link' +
              (gap < 0 || node?.result === 'revision' ? ' red' : '')
            }
            onClick={() => openDelivery({ id: p.id, milestoneId: node?.id })}
          >
            {node?.title || p.delivery || '项目交付'} ·{' '}
            {gap === 0
              ? '今天到期'
              : gap < 0
                ? '逾期 ' + -gap + ' 天'
                : '还有 ' + gap + ' 天'}
            {node && ' · ' + acceptanceStates[node.result]}
          </button>
        )}
        {p.block && (
          <p>
            <b>阻塞</b> {p.block}
          </p>
        )}
        <button className="primary briefNext" onClick={() => openStep(p, step)}>
          <Icon name={task ? 'play' : waiting.length ? 'clock' : 'flag'} />
          {task
            ? (w.timer.taskId === task.id &&
              ['paused', 'running'].includes(w.timer.phase)
                ? '当前专注'
                : task.status === 'doing'
                  ? '继续'
                  : '下一步') + ' · '
            : ''}
          {step.title}
        </button>
        {first && (
          <div className="briefWait">
            <button
              className="link"
              onClick={() => ui({ dialog: { kind: 'waiting', project: p.id } })}
            >
              等待 {waiting.length} 项
            </button>
            <button
              className="link"
              onClick={() =>
                ui({
                  dialog: { kind: 'task', id: first.id, enterWaiting: true },
                })
              }
            >
              {waitSummary(first, today)}
              {first.due && <small>截止 {first.due}</small>}
            </button>
          </div>
        )}
        <details className="briefFacts">
          <summary>手填进度 {p.progress}% · 查看阶段与验收</summary>
          <ProgressSources p={p} />
        </details>
      </section>
      <DueFollowUps today={today} except={first?.id} />
    </>
  )
}
