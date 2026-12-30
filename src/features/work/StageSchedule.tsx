import { DelayEditor } from './DelayEditor'
import { same } from '../../domain/cloud'
import { useState, type FormEvent } from 'react'
import { projectStages } from '../../domain/workflow'
import { useWorkspace, ui, update, notify } from '../../store/workspace'
import type { StagePlanDates } from '../../domain/model'
export function StageSchedule({
  projectId,
  stageId,
}: {
  projectId: string
  stageId: string
}) {
  const p = useWorkspace((s) => s.data.projects.find((p) => p.id === projectId))
  const stage = p && projectStages(p).find((s) => s.id === stageId)
  const plan = p?.stagePlans?.[stageId]
  const [original] = useState(() => plan)
  const [start, setStart] = useState(plan?.start || '')
  const [end, setEnd] = useState(plan?.end || '')
  if (!stage || p?.archived) return <p>该阶段已移除或项目已归档。</p>
  function save(plan?: StagePlanDates) {
    if (
      !same(
        original,
        useWorkspace.getState().data.projects.find((x) => x.id === projectId)
          ?.stagePlans?.[stageId],
      )
    )
      return notify('阶段排期已变化，请重新打开。')
    update((w) => ({
      ...w,
      projects: w.projects.map((p) => {
        if (
          p.id !== projectId ||
          p.archived ||
          !projectStages(p).some((s) => s.id === stageId)
        )
          return p
        const stagePlans = { ...p.stagePlans }
        if (plan) stagePlans[stageId] = plan
        else delete stagePlans[stageId]
        return { ...p, stagePlans }
      }),
    }))
    ui({ dialog: null })
    notify('阶段排期已更新')
  }
  function submit(e: FormEvent) {
    e.preventDefault()
    if (start && end >= start) save({ start, end })
  }
  return (
    <>
      <form onSubmit={submit}>
        <h3>
          {p?.name} / {stage.name}
        </h3>
        <div className="two">
          <label>
            阶段开始日
            <input
              type="date"
              required
              value={start}
              onChange={(e) => setStart(e.target.value)}
            />
          </label>
          <label>
            阶段结束日
            <input
              type="date"
              required
              min={start}
              value={end}
              onChange={(e) => setEnd(e.target.value)}
            />
          </label>
        </div>
        <div className="actions">
          <button className="primary">保存排期</button>
          {plan && (
            <button type="button" onClick={() => save()}>
              清除手动排期
            </button>
          )}
        </div>
      </form>
      {p &&
        plan &&
        (start === plan.start && end === plan.end ? (
          <DelayEditor project={p} stageId={stageId} />
        ) : (
          <p>要联动后续排期，请先保存或还原当前日期。</p>
        ))}
    </>
  )
}
