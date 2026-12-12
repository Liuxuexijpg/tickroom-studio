import { projectStages, projectDates } from '../../domain/workflow'
import { useState } from 'react'
import { useWorkspace, ui, toggleTask } from '../../store/workspace'
import { active, projectOrder } from '../../domain/selectors'
import { itemTypes, statusLabels, type Task } from '../../domain/model'
import { dayGap, dateKey, weekStart, offsetDate } from '../../domain/dates'
import { Heading, Panel } from '../../components/Common'
export function TaskCheck({
  t,
  stage,
  archived,
}: {
  t: Task
  stage?: string
  archived?: boolean
}) {
  return (
    <div className={'taskLine ' + (t.done ? 'done' : '')}>
      <input
        type="checkbox"
        aria-label={'完成 ' + t.title}
        disabled={archived}
        checked={t.done}
        onChange={() => toggleTask(t.id)}
      />
      <button
        disabled={archived}
        onClick={() => ui({ dialog: { kind: 'task', id: t.id } })}
      >
        {t.title}
      </button>
      <small>
        {t.itemType && t.itemType !== 'task'
          ? itemTypes[t.itemType] + ' · '
          : ''}
        {stage ? stage + ' · ' : ''}
        {t.done ? '已完成' : statusLabels[t.status]}
      </small>
    </div>
  )
}
export function Timeline() {
  const w = useWorkspace((s) => s.data),
    ps = active(w).sort(projectOrder),
    [weekly, setWeekly] = useState(true),
    [period, setPeriod] = useState(0),
    today = new Date(),
    start = weekly
      ? new Date(offsetDate(period * 7, weekStart(today)) + 'T12:00:00')
      : new Date(today.getFullYear(), today.getMonth() + period, 1),
    days = weekly
      ? 7
      : new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate(),
    origin = dateKey(start),
    todayOffset = dayGap(dateKey(today), origin)
  return (
    <>
      <Heading
        title="甘特时间轴"
        sub="点击阶段名称设置起止日期。虚线为估算排期，菱形标记交付与验收。"
      />
      <Panel
        title={origin + ' — ' + offsetDate(days - 1, start)}
        action={
          <div className="actions">
            <div className="seg">
              <button aria-label="上一期" onClick={() => setPeriod(period - 1)}>
                ‹
              </button>
              <button onClick={() => setPeriod(0)}>本期</button>
              <button aria-label="下一期" onClick={() => setPeriod(period + 1)}>
                ›
              </button>
            </div>
            <div className="seg">
              {[true, false].map((v) => (
                <button
                  key={String(v)}
                  className={weekly === v ? 'on' : ''}
                  onClick={() => {
                    setWeekly(v)
                    setPeriod(0)
                  }}
                >
                  {v ? '按周' : '按月'}
                </button>
              ))}
            </div>
          </div>
        }
      >
        <div className="ganttArea">
          <div className="ganttRow">
            <small>阶段 / 日期</small>
            <div className="ruler">
              {Array.from({ length: days }, (_, i) => (
                <span key={i}>
                  {weekly || i % 5 === 0
                    ? Number(offsetDate(i, start).slice(8))
                    : ''}
                </span>
              ))}
            </div>
          </div>
          {ps.map((p) => {
            const endDate = p.due || projectDates(p).at(-1)?.due,
              span = endDate ? Math.max(0, dayGap(endDate, p.start) + 1) : 0,
              base = dayGap(p.start, origin)
            return (
              <section key={p.id}>
                <h3>{p.name}</h3>
                {projectStages(p).map((stage, i) => {
                  const plan = p.stagePlans?.[stage.id]
                  const left = Math.max(
                      0,
                      plan
                        ? dayGap(plan.start, origin)
                        : base + (span * i) / p.stages.length,
                    ),
                    right = Math.min(
                      days,
                      plan
                        ? dayGap(plan.end, origin) + 1
                        : base + (span * (i + 1)) / p.stages.length,
                    )
                  return (
                    <div className="ganttRow" key={i}>
                      <button
                        className="link stageDateButton"
                        title={
                          plan ? plan.start + ' 至 ' + plan.end : '设置阶段排期'
                        }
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
                        {stage.name}
                        <small>
                          {plan
                            ? plan.start.slice(5) + ' — ' + plan.end.slice(5)
                            : '估算'}
                        </small>
                      </button>
                      <div
                        className="lane"
                        style={{ backgroundSize: 100 / days + '% 100%' }}
                      >
                        {right > left && (
                          <b
                            style={{
                              left: (100 * left) / days + '%',
                              width: (100 * (right - left)) / days + '%',
                              background: plan ? p.color : 'transparent',
                              border: plan
                                ? undefined
                                : '1px dashed ' + p.color,
                              opacity: i > p.stage ? 0.45 : 1,
                            }}
                          />
                        )}
                        {todayOffset >= 0 && todayOffset < days && (
                          <i
                            style={{
                              left: (100 * (todayOffset + 0.5)) / days + '%',
                            }}
                          />
                        )}
                      </div>
                    </div>
                  )
                })}
                {projectDates(p).map((node) => (
                  <div className="ganttRow" key={node.key}>
                    <small title={node.delivery}>
                      {node.delivery}
                      {node.accepted ? ' ✓' : ''}
                    </small>
                    <div className="lane">
                      {dayGap(node.due, origin) >= 0 &&
                      dayGap(node.due, origin) < days ? (
                        <span
                          style={{
                            position: 'absolute',
                            left: (100 * dayGap(node.due, origin)) / days + '%',
                            color: p.color,
                          }}
                        >
                          ◆
                        </span>
                      ) : (
                        <small>{node.due} · 本期之外</small>
                      )}
                    </div>
                  </div>
                ))}
              </section>
            )
          })}
        </div>
      </Panel>
    </>
  )
}
