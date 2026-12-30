import { useState, type FormEvent } from 'react'
import { acceptanceStates, type DeliveryVersion } from '../../domain/model'
import { receipt } from '../../domain/delivery'
import { dateKey } from '../../domain/dates'
import { registerVersion, compareVersions } from '../../domain/projectFlow'
import { notify, useWorkspace } from '../../store/workspace'
import { useConfirmedAction } from '../worklog/commit'
function display(field: string, value: string | boolean) {
  if (field === 'result')
    return acceptanceStates[value as keyof typeof acceptanceStates]
  if (typeof value === 'boolean') return value ? '是' : '否'
  return value || '—'
}
export function Versions({
  project,
  node,
  version,
}: {
  project: string
  node: string
  version?: string
}) {
  const data = useWorkspace((s) => s.data)
  const p = data.projects.find((x) => x.id === project)
  const m = p?.milestones?.find((x) => x.id === node)
  const list = m?.versions || []
  const [a, first] = useState(list.at(-2)?.id || '')
  const [b, second] = useState(version || list.at(-1)?.id || '')
  const [editing, edit] = useState(false)
  const [base, remember] = useState(p)
  const [result, select] = useState<DeliveryVersion['result']>('pending')
  const [changedOnly, hide] = useState(false)
  const job = useConfirmedAction()
  const before = list.find((x) => x.id === a),
    after = list.find((x) => x.id === b)
  if (!p || !m) return <p>交付节点已移除。</p>
  const last = list.at(-1)
  const add = !p.archived && !receipt(p) && !last?.final
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!base) return
    const f = new FormData(e.currentTarget)
    const text = (field: string) => String(f.get(field) || '').trim()
    const entry: DeliveryVersion = {
      id: crypto.randomUUID(),
      day: text('day'),
      label: text('label'),
      materials: text('materials'),
      criteria: text('criteria'),
      changes: text('changes'),
      reviewer: text('reviewer'),
      result,
      reason: text('reason'),
      final: f.has('final'),
    }
    void job.submit(
      (w) => registerVersion(w, base, node, entry),
      () => {
        const latest = useWorkspace
          .getState()
          .data.projects.find((x) => x.id === project)
          ?.milestones?.find((x) => x.id === node)?.versions
        first(latest?.at(-2)?.id || '')
        second(latest?.at(-1)?.id || '')
        edit(false)
        notify('已保存交付版本')
      },
    )
  }
  const rows = before && after ? compareVersions(before, after) : []
  const choices = list.map((v) => (
    <option key={v.id} value={v.id}>
      {v.label} · {v.day}
    </option>
  ))
  return (
    <section className="versionBook">
      <header>
        <div>
          <small>
            {p.name} · {list.length} 版
          </small>
          <h3>{m.title}</h3>
        </div>
        {add && !editing && (
          <button
            className="primary"
            onClick={() => {
              remember(p)
              edit(true)
              select('pending')
            }}
          >
            ＋ 登记版本
          </button>
        )}
      </header>
      {last?.final && (
        <p className="versionFinal">
          已定稿 · {last.label} · {last.day} · {last.reviewer}
        </p>
      )}
      {!editing && !list.length && (
        <p>
          逐版登记文件名称、验收条件和退回原因。已保存的版本保留原样，重新提交时可对比差异。
        </p>
      )}
      {editing && (
        <form data-unsaved="true" onSubmit={submit}>
          <p>
            这里记录材料清单，原文件留在本机。版本评审与正式节点验收分别登记，只有通过节点验收后才能定稿。
          </p>
          <fieldset disabled={job.busy}>
            <div className="two">
              <label>
                版本号
                <input
                  name="label"
                  required
                  maxLength={80}
                  defaultValue={'V' + (list.length + 1)}
                />
              </label>
              <label>
                提交日
                <input
                  type="date"
                  name="day"
                  required
                  max={dateKey()}
                  defaultValue={dateKey()}
                />
              </label>
            </div>
            <label>
              材料清单
              <textarea
                name="materials"
                required
                maxLength={3000}
                rows={3}
                defaultValue={last?.materials || m.deliverable}
                placeholder="每行一个文件名或文档编号"
              />
            </label>
            <label>
              验收条件
              <textarea
                name="criteria"
                required
                maxLength={1600}
                rows={2}
                defaultValue={last?.criteria || m.criteria}
              />
            </label>
            <label>
              修改说明
              <textarea
                name="changes"
                required={!!last}
                maxLength={1400}
                rows={2}
                placeholder={last ? '本轮改动和已解决的问题' : '首版可不填'}
              />
            </label>
            <div className="two">
              <label>
                本轮结果
                <select
                  value={result}
                  onChange={(e) => select(e.target.value as typeof result)}
                >
                  {Object.entries(acceptanceStates).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                评审人
                <input
                  required={result !== 'pending'}
                  name="reviewer"
                  maxLength={120}
                />
              </label>
            </div>
            <label>
              {result === 'revision' ? '退回原因' : '评审意见'}
              <textarea
                name="reason"
                required={result === 'revision'}
                rows={2}
                maxLength={1400}
              />
            </label>
            {result === 'accepted' &&
              (m.result === 'accepted' ? (
                <label className="tickChoice">
                  <input name="final" type="checkbox" />
                  登记为定稿，停止追加版本
                </label>
              ) : (
                <p>正式节点通过后可登记定稿。</p>
              ))}
          </fieldset>
          {job.error && (
            <p className="red" role="alert">
              {job.error}
            </p>
          )}
          <div className="actions">
            <button
              type="button"
              disabled={job.busy}
              onClick={() => edit(false)}
            >
              取消登记
            </button>
            <button className="primary" disabled={job.sending}>
              {job.waiting ? '核对保存' : '保存版本'}
            </button>
          </div>
        </form>
      )}
      {!editing && list.length >= 2 && (
        <>
          <div className="two">
            <label>
              基准版
              <select value={a} onChange={(e) => first(e.target.value)}>
                {choices}
              </select>
            </label>
            <label>
              对比版
              <select value={b} onChange={(e) => second(e.target.value)}>
                {choices}
              </select>
            </label>
          </div>
          {a === b ? (
            <p>请选择两个不同的版本。</p>
          ) : (
            <>
              <button
                aria-pressed={changedOnly}
                onClick={() => hide(!changedOnly)}
              >
                {changedOnly ? '显示全部' : '只看差异'} ·{' '}
                {rows.filter((r) => r.changed).length} 处变化
              </button>
              <div className="versionGrid">
                {rows
                  .filter((r) => !changedOnly || r.changed)
                  .map((r) => (
                    <div key={r.field} className={r.changed ? 'differs' : ''}>
                      <small>{r.label}</small>
                      <span>{display(r.field, r.before)}</span>
                      <span>{display(r.field, r.after)}</span>
                    </div>
                  ))}
              </div>
            </>
          )}
        </>
      )}
      {list
        .slice()
        .reverse()
        .map((v) => (
          <details
            key={v.id}
            open={list.length === 1 || version === v.id || undefined}
            className="versionItem"
          >
            <summary>
              {v.label} · {v.day} · {acceptanceStates[v.result]}{' '}
              {v.final && ' · 定稿'}
            </summary>
            <p>材料 · {v.materials}</p>
            <p>条件 · {v.criteria}</p>
            {v.changes && <p>改动 · {v.changes}</p>}
            {v.reason && <p>评审意见 · {v.reason}</p>}
            {v.reviewer && <small>评审人 · {v.reviewer}</small>}
          </details>
        ))}
    </section>
  )
}
