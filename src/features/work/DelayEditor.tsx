import { useState, useRef } from 'react'
import { dateKey } from '../../domain/dates'
import {
  delayPlan,
  applyDelay,
  delayKeys,
  type DelayPlan,
} from '../../domain/stageDelay'
import {
  useWorkspace,
  notify,
  update,
  ui,
  confirmWrite,
} from '../../store/workspace'
import { useConfirmedAction } from '../worklog/commit'
import { type Project } from '../../domain/model'
import { projectStages } from '../../domain/workflow'
import { receipt } from '../../domain/delivery'
export function DelayEditor({
  project: p,
  stageId,
}: {
  project: Project
  stageId: string
}) {
  const [days, setDays] = useState('3')
  const [preview, show] = useState<DelayPlan>()
  const [keys, select] = useState<string[]>([])
  const [reason, why] = useState('')
  const [error, warn] = useState('')
  const [originalDay, freeze] = useState('')
  const job = useConfirmedAction()
  const restore = useRef<ReturnType<typeof applyDelay>['undo']>(undefined)
  if (
    receipt(p) ||
    p.archived ||
    !p.stagePlans?.[stageId] ||
    !projectStages(p)
      .slice(p.stage)
      .some((s) => s.id === stageId)
  )
    return null
  function calculate() {
    try {
      const value = delayPlan(
        useWorkspace.getState().data,
        p.id,
        stageId,
        Number(days),
      )
      select(delayKeys(value))
      show(value)
      freeze(dateKey())
      warn('')
    } catch (err) {
      warn(err instanceof Error ? err.message : '请检查阶段日期。')
    }
  }
  function save() {
    if (!preview) return

    void job.submit(
      (w) => {
        if (dateKey() !== originalDay) throw Error('已跨天，请重新预览。')
        const action = applyDelay(w, preview, keys, reason, originalDay)
        restore.current = action.undo
        return action
      },
      () => {
        ui({ dialog: null })
        notify(
          '已顺延 ' + keys.length + ' 项排期',
          restore.current
            ? () => {
                const current = useWorkspace.getState().data
                const back = restore.current!(current)
                if (current === back)
                  return notify('相关数据已变更，请核对后单独调整。')
                update(() => back)
                void confirmWrite(
                  (w) =>
                    w.projects.find((x) => x.id === p.id)?.stagePlans?.[stageId]
                      ?.end === preview.p.stagePlans![stageId].end,
                ).then(
                  () => notify('已撤销联动顺延'),
                  () => notify('请检查撤销同步结果'),
                )
              }
            : null,
        )
      },
    )
  }
  const dueKey = 'delivery:' + p.id
  const moving = keys.includes(dueKey)
  const deadline = moving
    ? preview?.rows.find((r) => r.key === dueKey)?.to
    : p.due
  const pastEnd = (s: string) =>
    !!deadline &&
    (s.match(/\d{4}-\d{2}-\d{2}/g) || []).some((d) => d > deadline)
  return (
    <details className="delayEditor">
      <summary>联动顺延</summary>
      <p>
        从已保存的排期计算。只延长本阶段结束日，后续阶段可一起移动。按自然日计算，重复任务、等待跟进和已评审节点保留。
      </p>
      <fieldset disabled={job.busy}>
        <div className="dayOps">
          <input
            aria-label="顺延天数"
            type="number"
            min={1}
            max={365}
            value={days}
            onChange={(e) => {
              setDays(e.target.value)
              show(undefined)
            }}
          />
          天
          <button type="button" onClick={calculate}>
            预览影响
          </button>
        </div>
        {preview && (
          <>
            <div className="dayOps">
              <button onClick={() => select(delayKeys(preview, false))}>
                只调阶段
              </button>
              <button onClick={() => select(delayKeys(preview))}>
                包含节点和任务
              </button>
            </div>
            <div className="moveList">
              {preview.rows.map((r) => {
                const selected = keys.includes(r.key)
                return (
                  <label key={r.key}>
                    <input
                      type="checkbox"
                      checked={selected}
                      disabled={r.key === 'stage:' + stageId}
                      onChange={(e) =>
                        select(
                          e.target.checked
                            ? [...keys, r.key]
                            : keys.filter((k) => k !== r.key),
                        )
                      }
                    />
                    <div>
                      <b>
                        {
                          {
                            stage: '阶段',
                            node: '节点',
                            task: '任务',
                            delivery: '交付',
                          }[r.kind]
                        }{' '}
                        · {r.label}
                      </b>
                      <small>{r.from}</small>
                      {selected && <div className="blue">→ {r.to}</div>}
                      {pastEnd(selected ? r.to : r.from) && (
                        <small className="red">晚于计划交付日</small>
                      )}
                    </div>
                  </label>
                )
              })}
            </div>
            {preview.skipped.length > 0 && (
              <p>已跳过 · {preview.skipped.join('、')}</p>
            )}
            {moving ? (
              <label>
                交付计划变更原因
                <input
                  type="text"
                  value={reason}
                  maxLength={500}
                  onChange={(e) => why(e.target.value)}
                />
              </label>
            ) : (
              <p>项目交付日不变 · {p.due || '未设置'}</p>
            )}
          </>
        )}
      </fieldset>
      {(error || job.error) && (
        <p className="red" role="alert">
          {error || job.error}
        </p>
      )}
      {preview && (
        <button
          type="button"
          className="primary"
          disabled={job.sending || (moving && !reason.trim())}
          onClick={save}
        >
          {job.waiting ? '核对保存结果' : '确认顺延 ' + keys.length + ' 项'}
        </button>
      )}
    </details>
  )
}
