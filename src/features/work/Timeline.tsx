import { useState, type CSSProperties } from 'react'
import { Heading } from '../../components/Common'
import { Icon } from '../../components/Icon'
import type { Project, Task } from '../../domain/model'
import { receipt, commitment, receiptDetail } from '../../domain/delivery'
import { acceptanceStates } from '../../domain/model'
import { active, projectOrder } from '../../domain/selectors'
import { projectDates } from '../../domain/workflow'
import { dayGap } from '../../domain/dates'
import { byDeadline } from '../../domain/taskList'
import {
  stageRows,
  timeRange,
  position,
  type Scale,
  type Range,
} from '../../domain/timeline'
import { openDelivery, ui, useUI, useWorkspace } from '../../store/workspace'
import { ExampleEntry } from './ExampleEntry'
import { TaskCheck } from './WorkPages'

const scales = { cycle: '全周期', week: '按周', month: '按月' }
const short = (day: string) => day.slice(5).replace('-', '/')
export function Timeline() {
  const w = useWorkspace((s) => s.data)
  const selection = useUI((s) => s.timelineProject)
  const [scale, setScale] = useState<Scale>('cycle')
  const [period, setPeriod] = useState(0)
  const all = active(w).sort(projectOrder)
  const project = all.find((p) => p.id === selection)
  const projects = project ? [project] : all
  const range = timeRange(projects, scale, period)
  return (
    <div className="portfolio timeline">
      <Heading
        title="甘特时间轴"
        action={
          <div className="portfolioActions">
            <ExampleEntry />
            <select
              aria-label="时间轴项目"
              value={project?.id || ''}
              onChange={(e) => ui({ timelineProject: e.target.value })}
            >
              <option value="">全部在办项目</option>
              {all.map((p) => (
                <option value={p.id} key={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        }
      />
      {!projects.length ? (
        <section className="surface portfolioEmpty">
          <Icon name="gantt" />
          <p>暂无在办项目。试试联调示例，或为新项目安排阶段。</p>
          <button
            className="primary"
            onClick={() => ui({ dialog: { kind: 'project' } })}
          >
            新建项目
          </button>
        </section>
      ) : (
        <>
          <div className="timelineTools">
            <div className="seg" aria-label="时间轴范围">
              {(Object.keys(scales) as Scale[]).map((v) => (
                <button
                  key={v}
                  aria-pressed={scale === v}
                  className={v === scale ? 'on' : ''}
                  onClick={() => {
                    setScale(v)
                    setPeriod(0)
                  }}
                >
                  {scales[v]}
                </button>
              ))}
            </div>
            <div className="rangeCaption">
              {scale !== 'cycle' && (
                <button
                  aria-label="上一期"
                  onClick={() => setPeriod(period - 1)}
                >
                  ‹
                </button>
              )}
              <time>
                {range.origin} — {range.end}
              </time>
              {scale !== 'cycle' && (
                <>
                  <button
                    aria-label="下一期"
                    onClick={() => setPeriod(period + 1)}
                  >
                    ›
                  </button>
                  <button onClick={() => setPeriod(0)}>本期</button>
                </>
              )}
            </div>
            <div className="timelineLegend">
              <span className="previous">已过阶段</span>
              <span className="current">当前阶段</span>
              <span className="upcoming">后续阶段</span>
              <span className="gate">验收 / 交付</span>
            </div>
          </div>
          {projects.map((p) => (
            <ProjectChart
              key={p.id}
              p={p}
              tasks={w.tasks.filter((t) => t.source === p.id)}
              range={range}
            />
          ))}
          <p className="help chartHelp">
            点阶段名称或色条调整排期，点任务数量展开清单。虚线表示估算排期。阶段颜色按项目当前阶段划分。
          </p>
        </>
      )}
    </div>
  )
}
function ProjectChart({
  p,
  tasks,
  range,
}: {
  p: Project
  tasks: Task[]
  range: Range
}) {
  const [expanded, toggle] = useState('')
  const rows = stageRows(p, range)
  const dates = projectDates(p)
  const nodes = p.milestones || []
  const done = tasks.filter((t) => t.done).length
  const projectDatesOnly = dates.filter(
    (d) =>
      !nodes.some(
        (n) => n.id === d.key && rows.some((r) => r.id === n.stageId),
      ),
  )
  function nodeInfo(key: string) {
    const m = nodes.find((n) => n.id === key)
    const state = m?.result ?? (receipt(p) ? 'accepted' : 'delivery')
    const show = () => openDelivery({ id: p.id, milestoneId: m?.id })
    return {
      m,
      state,
      show,
      label: m ? acceptanceStates[m.result] : receipt(p) ? '已签收' : '交付',
    }
  }
  return (
    <section className="surface projectChart" aria-label={p.name + ' 排期'}>
      <header className="chartSummary">
        <div>
          <button
            className="portfolioName"
            onClick={() => ui({ drawer: { kind: 'project', id: p.id } })}
          >
            <i className="projectDot" style={{ background: p.color }} />
            {p.name}
            <Icon name="chev" />
          </button>
          <span className="chartPhase">
            {p.stages[p.stage]} · {p.stage + 1}/{p.stages.length}
          </span>
        </div>
        <div className="chartStats">
          <span>
            进度 <b>{p.progress}%</b>
          </span>
          <span>
            任务{' '}
            <b>
              {done}/{tasks.length}
            </b>
          </span>
          <span>
            验收{' '}
            <b>
              {nodes.filter((n) => n.result === 'accepted').length}/
              {nodes.length}
            </b>
          </span>
          <button
            className="link"
            onClick={() => ui({ dialog: { kind: 'project', id: p.id } })}
          >
            <Icon name="edit" />
            编辑项目
          </button>
        </div>
      </header>
      {receipt(p) || p.dueChanges?.length ? (
        <div className="deliveryTrack">
          {commitment(p) && '原定 ' + commitment(p)} ·{' '}
          {p.due ? '计划 ' + p.due : '暂未排期'}
          {receipt(p) && ' · ' + receiptDetail(p)}
        </div>
      ) : null}
      {p.block && (
        <div className="chartRisk">
          <Icon name="alert" /> <b>阻塞</b>
          <span>{p.block}</span>
        </div>
      )}
      <div
        className="chartGrid"
        style={
          {
            '--grid-step':
              100 / (range.days === 7 ? 7 : range.ticks.length - 1) + '%',
          } as CSSProperties
        }
      >
        <div className="chartLine axisLine">
          <div className="phaseMeta">
            <b>项目阶段</b>
            <span>起止日期</span>
            <span>任务</span>
          </div>
          <div className="scaleLine">
            {range.ticks.map((d) => (
              <time
                dateTime={d.date}
                key={d.date}
                style={{ left: position(d.date, range) + '%' }}
              >
                {d.label}
              </time>
            ))}
            {range.today !== null && (
              <em
                style={{ left: 'clamp(16px,' + range.today + '%,100% - 16px)' }}
              >
                今天
              </em>
            )}
          </div>
        </div>
        {rows.map((row) => {
          const list = tasks
            .filter((t) => t.stageId === row.id)
            .sort((a, b) => Number(a.done) - Number(b.done) || byDeadline(a, b))
          const show = expanded === row.id
          const edit = () =>
            ui({
              dialog: { kind: 'stagePlan', projectId: p.id, stageId: row.id },
            })
          const dateLabel = row.plan
            ? short(row.plan.start) + ' – ' + short(row.plan.end)
            : row.label
          const markers = nodes.filter((n) => n.stageId === row.id)
          return (
            <div className={'phaseGroup ' + row.state} key={row.id}>
              <div
                className="chartLine"
                aria-current={row.state === 'current' ? 'step' : undefined}
              >
                <div className="phaseMeta">
                  <button
                    className="phaseName"
                    title={row.name + ' · ' + row.label}
                    aria-label={row.name + ' 排期'}
                    onClick={edit}
                  >
                    <i>{String(row.index + 1).padStart(2, '0')}</i>
                    <span>{row.name}</span>
                    <time>{dateLabel}</time>
                  </button>
                  <button
                    className="phaseCount"
                    aria-label={row.name + ' 任务 ' + list.length}
                    aria-expanded={show}
                    onClick={() => toggle(show ? '' : row.id)}
                  >
                    {list.filter((t) => t.done).length}/{list.length}
                    <Icon name="chev" />
                  </button>
                </div>
                <div className="phaseLane">
                  {range.today !== null && (
                    <i
                      className="todayLine"
                      style={{ left: range.today + '%' }}
                    />
                  )}
                  {row.bar && (
                    <button
                      type="button"
                      className={'phaseBar' + (!row.plan ? ' estimated' : '')}
                      style={{
                        left: row.bar.left + '%',
                        width: row.bar.width + '%',
                      }}
                      onClick={edit}
                      title={row.name + ' · ' + row.label}
                      aria-label={'调整 ' + row.name + ' 排期'}
                    />
                  )}
                  {markers.map((m) => {
                    const x = position(m.due, range)
                    if (x === null) return null
                    const { state, show, label } = nodeInfo(m.id)
                    return (
                      <button
                        key={m.id}
                        className={'gateMark ' + state}
                        title={m.title + ' · ' + m.due + ' · ' + label}
                        aria-label={'验收 ' + m.title + ' ' + label}
                        style={{ left: x + '%' }}
                        onClick={show}
                      />
                    )
                  })}
                </div>
              </div>
              {show && (
                <div className="phaseTasks">
                  <header>
                    <b>{row.name}</b>
                    <small>{row.label}</small>
                    <button
                      className="link blue"
                      onClick={() =>
                        ui({
                          dialog: {
                            kind: 'task',
                            source: p.id,
                            stageId: row.id,
                          },
                        })
                      }
                    >
                      <Icon name="plus" />
                      添加任务
                    </button>
                  </header>
                  {list.map((t) => (
                    <TaskCheck key={t.id} t={t} />
                  ))}
                  {!list.length && <p className="help">这个阶段还没有任务。</p>}
                </div>
              )}
            </div>
          )
        })}
        {projectDatesOnly.length > 0 && (
          <div className="chartLine projectDeadline">
            <div className="phaseMeta">
              <b>项目节点</b>
              {p.due && (
                <small>
                  {receipt(p) ? '已签收 ' : '交付 '}
                  {short(receipt(p)?.day || p.due)}
                </small>
              )}
            </div>
            <div className="phaseLane">
              {range.today !== null && (
                <i className="todayLine" style={{ left: range.today + '%' }} />
              )}
              {projectDatesOnly.map((d) => {
                const x = position(d.due, range)
                const { state, label, show } = nodeInfo(d.key)
                return x === null ? null : (
                  <button
                    key={d.key}
                    className={'gateMark ' + state}
                    style={{ left: x + '%' }}
                    onClick={show}
                    title={d.delivery + ' · ' + d.due}
                    aria-label={label + ' ' + d.delivery}
                  />
                )
              })}
            </div>
          </div>
        )}
      </div>
      <section className="chartGates">
        <header>
          <h3>验收与交付</h3>
          <button
            className="link blue"
            onClick={() => ui({ dialog: { kind: 'milestone', project: p.id } })}
          >
            <Icon name="plus" />
            验收节点
          </button>
        </header>
        <div>
          {dates.map((d) => {
            const { state, show, label } = nodeInfo(d.key)
            return (
              <button
                key={d.key}
                className={'gateCard ' + state}
                onClick={show}
              >
                <time
                  dateTime={d.due}
                  className={!d.accepted && dayGap(d.due) < 0 ? 'red' : ''}
                >
                  {short(d.due)}
                </time>
                <b>{d.delivery || '项目交付'}</b>
                <small>{label}</small>
              </button>
            )
          })}
        </div>
        {!dates.length && (
          <p className="help">可按合同约定添加节点与验收标准。</p>
        )}
      </section>
    </section>
  )
}
