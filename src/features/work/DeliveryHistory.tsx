import { useState, type FormEvent } from 'react'
import {
  acceptanceStates,
  type Project,
  type Milestone,
} from '../../domain/model'
import { dateKey } from '../../domain/dates'
import { commitment, receipt, receiptDetail, sign } from '../../domain/delivery'
import { same } from '../../domain/cloud'
import {
  update,
  notify,
  confirmWrite,
  useWorkspace,
} from '../../store/workspace'

export function ReviewHistory({ node }: { node?: Milestone }) {
  if (!node?.rounds?.length) return null
  return (
    <details className="deliveryHistory">
      <summary>验收历程 · {node.rounds.length} 条</summary>
      {[...node.rounds].reverse().map((r, i) => (
        <div key={i}>
          <b>
            {r.day || '旧记录 · 无日期'} · {acceptanceStates[r.result]}{' '}
            {r.reviewer}
          </b>
          {r.criteria && <p>条件 · {r.criteria}</p>}
          {r.record && <p>{r.record}</p>}
          {r.exception && (
            <p>
              补办 · {r.exception} · {r.followUp} 复查
            </p>
          )}
          {!!r.openItems?.length && (
            <p>当时未完成 · {r.openItems.join('、')}</p>
          )}
        </div>
      ))}
    </details>
  )
}
export function DeliveryHistory({ p }: { p: Project }) {
  const [editing, start] = useState<Project>()
  const [saving, save] = useState(false)
  const [error, setError] = useState('')
  if (!p.delivery && !p.receipts?.length && !p.dueChanges?.length) return null
  const signed = receipt(p)
  const baseline = commitment(p)
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (saving) return
    if (
      !same(
        editing,
        useWorkspace.getState().data.projects.find((x) => x.id === p.id),
      )
    )
      return setError('项目已更改，请取消后重新核对。')
    const form = new FormData(e.currentTarget)
    try {
      const next = sign(p, {
        kind: signed ? 'revoked' : 'received',
        day: String(form.get('date')),
        by: String(form.get('by')),
        evidence: String(form.get('evidence')),
      })
      save(true)
      update((w) => ({
        ...w,
        projects: w.projects.map((x) => (x.id === p.id ? next : x)),
      }))
      start(undefined)
      await confirmWrite((w) =>
        same(w.projects.find((x) => x.id === p.id)?.receipts, next.receipts),
      )
      notify(
        signed
          ? '已撤销签收，交付日期重新进入日程'
          : '已登记签收，交付提醒已停止',
      )
    } catch (e) {
      setError(e instanceof Error ? e.message : '未确认保存，请检查工作区')
    } finally {
      save(false)
    }
  }
  return (
    <section className="detailSection shipment">
      <div className="subhead">
        <h3>项目交付</h3>
        {!editing && !p.archived && p.due && (
          <button
            className="link blue"
            disabled={saving}
            onClick={() => {
              setError('')
              start(p)
            }}
          >
            {signed ? '撤销签收' : '登记签收'}
          </button>
        )}
      </div>
      <p>{p.delivery || '暂未安排交付'}</p>
      <small>
        {baseline && baseline !== p.due ? '原定 ' + baseline + ' · ' : ''}
        {p.due ? '计划 ' + p.due : ''}
      </small>
      {signed && <p className="signed">{receiptDetail(p)}</p>}
      {editing && (
        <form onSubmit={submit}>
          <div className="two">
            <label>
              {signed ? '撤销日期' : '实际交付日'}
              <input
                type="date"
                name="date"
                required
                min={p.receipts?.at(-1)?.day || p.start}
                max={dateKey()}
                defaultValue={dateKey()}
              />
            </label>
            <label>
              {signed ? '经办人' : '签收人'}
              <input name="by" autoComplete="off" required maxLength={120} />
            </label>
          </div>
          <label>
            {signed ? '撤销原因' : '签收凭证或出处'}
            <textarea
              required
              name="evidence"
              maxLength={1500}
              placeholder={
                signed ? '原记录会保留' : '例如签收单编号、确认邮件主题'
              }
            />
          </label>
          <small>
            {signed
              ? '恢复原交付提醒，保留签收记录。'
              : '只停止本次交付提醒。未完成任务和验收节点仍需处理。'}
          </small>
          <div className="actions">
            <button className="primary" disabled={saving}>
              {signed ? '确认撤销' : '确认签收'}
            </button>
            <button
              type="button"
              onClick={() => {
                start(undefined)
                setError('')
              }}
            >
              取消
            </button>
          </div>
        </form>
      )}
      {error && (
        <p role="alert" className="red">
          {error}
        </p>
      )}
      {(!!p.receipts?.length || !!p.dueChanges?.length) && (
        <details className="deliveryHistory">
          <summary>查看交付与调整记录</summary>
          {[...(p.receipts || [])].reverse().map((r, i) => (
            <div key={i}>
              <b>
                {r.day} · {r.kind === 'received' ? '签收' : '撤销'} · {r.by}
              </b>
              <p>
                {r.delivery} · 计划 {r.due}
              </p>
              <p>{r.evidence}</p>
            </div>
          ))}
          {[...(p.dueChanges || [])].reverse().map((r, i) => (
            <div key={'c' + i}>
              <b>
                {r.day} · {r.from || '未安排'} → {r.to || '未安排'}
              </b>
              <p>{r.reason}</p>
            </div>
          ))}
        </details>
      )}
    </section>
  )
}
