import { offerIdle, resetIdle } from './IdleReview'
import { applyDock, dockSummary, type DockChange } from '../../domain/dock'
import { same } from '../../domain/cloud'
import { currentValues } from '../../domain/operations'
import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { assistantNames, type Answer, type Assistant } from '../../domain/agent'
import {
  askAssistant,
  liveSuggestion,
  type Suggestion,
} from '../../domain/proposals'
import { acceptProposal } from '../../domain/agentWorkspace'
import { dateKey } from '../../domain/dates'
import { remaining } from '../../domain/focus'
import type { DeskQuery, WidgetSummary } from '../../domain/companion'
import { cloud, useCloud } from '../../store/cloud'
import {
  useStorage,
  useWorkspace,
  ui,
  notify,
  update,
  confirmWrite,
  useUI,
} from '../../store/workspace'
import { useConfirmedAction } from './commit'

const useSuggestions = create<{ rows: Suggestion[] }>(() => ({ rows: [] }))
function remove(client?: Assistant) {
  useSuggestions.setState((s) => ({
    rows: client ? s.rows.filter((r) => r.client !== client) : [],
  }))
}
function finish(row: Suggestion, state: 'applied' | 'dismissed') {
  useSuggestions.setState((s) => ({
    rows: s.rows.map((r) => (r === row ? { ...r, state } : r)),
  }))
}
function ready() {
  const state = useCloud.getState()
  return (
    !useWorkspace.getState().preview &&
    !useStorage.getState().fatal &&
    !useStorage.getState().unsaved &&
    (!cloud || (state.phase === 'ready' && !!state.identity))
  )
}
async function changeFromDock(change: DockChange): Promise<Answer> {
  if (
    change.kind !== 'jot' &&
    (useUI.getState().dialog || document.querySelector('dialog[open]'))
  )
    return { ok: false, error: '请先处理主窗口中的弹窗。' }
  try {
    const next = applyDock(useWorkspace.getState().data, change)
    update(() => next)
    await confirmWrite((w) =>
      change.kind === 'jot'
        ? w.inbox?.[change.id]?.text === change.text.trim()
        : change.kind === 'finish'
          ? !!w.tasks.find((t) => t.id === change.item.id)?.done
          : same(w.timer, next.timer),
    )
    return { ok: true, value: true }
  } catch {
    return { ok: false, error: '未能确认更改，请打开工作区核对后再操作。' }
  }
}
function reply(q: DeskQuery): Answer | Promise<Answer> {
  if (!ready())
    return {
      ok: false,
      error: '请先退出示例，确认工作区已保存、云端同步正常。',
    }
  const w = useWorkspace.getState().data
  const { rows } = useSuggestions.getState()
  const now = Date.now()
  if (q.kind === 'focusSegments') {
    const recent = w.sessions.slice(-64).map((s) => [s.start, s.end])
    if (w.timer.started !== null)
      recent.push([w.timer.started, w.timer.started + w.timer.remaining * 1000])
    return { ok: true, value: recent }
  }
  if (q.kind === 'idle') {
    offerIdle(q.range)
    return { ok: true, value: true }
  }
  if (q.kind === 'dock')
    return { ok: true, value: dockSummary(w, q.hideDetails) }
  if (q.kind === 'dockChange') return changeFromDock(q.change)
  if (q.kind === 'summary') {
    const today = dateKey(new Date(now))
    const { timer } = w
    const active = timer.phase === 'running' || timer.phase === 'paused'
    const label = active
      ? timer.phase === 'paused'
        ? '专注已暂停'
        : '专注中'
      : '今天的工作'
    const ids = new Set([
      'work',
      ...w.projects.filter((p) => !p.archived).map((p) => p.id),
    ])
    const tasks = w.tasks.filter((t) => t.area === 'work' && ids.has(t.source))
    const due = tasks.filter(
      (t) =>
        !t.done &&
        (t.status === 'doing' ||
          (t.due && t.due <= today) ||
          (t.waiting?.followUp && t.waiting.followUp <= today)),
    )
    const title = q.hideDetails
      ? label
      : (active
          ? tasks.find((t) => t.id === timer.taskId)
          : due.find((t) => t.status === 'doing') || due[0]
        )?.title || label
    const value: WidgetSummary = {
      title: title.slice(0, 180),
      phase: timer.phase,
      remaining: remaining(timer, now),
      due: due.length,
      completed: tasks.filter((t) => t.done && t.completedOn === today).length,
      pending: rows.filter(
        (s) => liveSuggestion(s, now) && s.state === 'pending',
      ).length,
    }
    return { ok: true, value }
  }
  try {
    const result = askAssistant(w, rows, q.call, now)
    useSuggestions.setState({ rows: result.rows })
    return result.answer
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error ? err.message : '未能处理建议，请重新核对数据。',
    }
  }
}
export function useCompanion() {
  const identity = useCloud((s) => s.identity)
  useEffect(() => {
    const api = window.tickroom || window.tickroomInbox
    if (!api?.onDeskRequest) return
    const off = api.onDeskRequest(reply, remove)
    const timer = setInterval(() => {
      const { rows } = useSuggestions.getState()
      if (rows.some((s) => !liveSuggestion(s)))
        useSuggestions.setState({ rows: rows.filter((s) => liveSuggestion(s)) })
    }, 30000)
    return () => {
      off()
      resetIdle()
      clearInterval(timer)
      remove()
    }
  }, [identity])
}
export function SuggestionButton() {
  const count = useSuggestions(
    (s) => s.rows.filter((r) => r.state === 'pending').length,
  )
  return count ? (
    <button
      className="assistantCount"
      onClick={() => ui({ dialog: { kind: 'assistantInbox' } })}
      aria-label={'助手建议 ' + count}
    >
      建议 <b>{count}</b>
    </button>
  ) : null
}
function SuggestionCard({ row }: { row: Suggestion }) {
  const job = useConfirmedAction()
  const { heading, fields } = row.preview
  function approve() {
    void job.submit(
      (w) => {
        if (
          !ready() ||
          !liveSuggestion(row) ||
          !useSuggestions.getState().rows.includes(row)
        )
          throw Error('这条建议已失效，请重新查询。')
        return acceptProposal(w, row.proposal, row.client, row.id, row.preview)
      },
      () => {
        finish(row, 'applied')
        notify('已保存 · ' + heading.slice(0, 36))
      },
    )
  }
  return (
    <article className="assistantCard">
      <form
        hidden
        data-unsaved={job.busy}
        onSubmit={(e) => e.preventDefault()}
      />
      <small>
        {assistantNames[row.client]} ·{' '}
        {new Date(row.at).toLocaleTimeString('zh-CN', {
          hour: '2-digit',
          minute: '2-digit',
        })}
      </small>
      <h3>{heading}</h3>
      {fields.map((s, i) => (
        <p key={i}>{s}</p>
      ))}
      {job.error && (
        <p className="red" role="alert">
          {job.error}
        </p>
      )}
      <div className="actions">
        <button disabled={job.sending} onClick={approve} className="primary">
          {job.sending
            ? '正在保存…'
            : job.waiting
              ? '重新确认保存结果'
              : '确认执行'}
        </button>
        <button disabled={job.busy} onClick={() => finish(row, 'dismissed')}>
          忽略
        </button>
      </div>
    </article>
  )
}
const agentLabels = { ...assistantNames, model: '内置 AI' }
export function OperationLog() {
  const data = useWorkspace((s) => s.data)
  const [q, query] = useState('')
  const [count, more] = useState(8)
  const [ask, confirm] = useState(false)
  const [filter, choose] = useState('')
  const all = Object.entries(data.operations || {}).sort(
    (a, b) => b[1].at - a[1].at,
  )
  const job = useConfirmedAction()
  if (!all.length) return null
  const rows = all.filter(
    ([, v]) =>
      (!filter || v.client === filter) &&
      [v.heading, ...v.changes.map((x) => x.title)]
        .join(' ')
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
  )
  return (
    <section className="changeList">
      <h3>已执行记录 · {all.length}</h3>
      <p>
        保存最近 120
        次以内的确认结果。展开对比现在的值，长内容只展示开头。查询、被忽略的建议和密钥不写入记录。
      </p>
      <div className="dayOps">
        <input
          type="search"
          aria-label="搜索操作记录"
          placeholder="搜索项目或任务"
          value={q}
          onChange={(e) => query(e.target.value)}
        />
        <select
          value={filter}
          aria-label="筛选助手"
          onChange={(e) => choose(e.target.value)}
        >
          <option value="">全部助手</option>
          {Object.entries(agentLabels).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </div>
      {rows.slice(0, count).map(([k, op]) => (
        <details className="opItem" key={k}>
          <summary>
            <small>
              {agentLabels[op.client]} ·{' '}
              {new Date(op.at).toLocaleString('zh-CN', {
                month: 'numeric',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              })}
            </small>
            <b>{op.heading}</b>
          </summary>
          {!op.changes.length && <p>与原数据一致，未改动显示字段。</p>}
          {op.changes.map((change, i) => {
            const current = currentValues(data, change)
            return (
              <article key={i}>
                <b>{change.title}</b>
                {change.fields.map((f, j) => (
                  <div className="opField" key={j}>
                    <span>{f.label}</span>
                    <div>
                      {f.from || '空'} → <strong>{f.to || '空'}</strong>
                      {current && current[j] !== f.to && (
                        <small>现在 · {current[j] || '空'}</small>
                      )}
                    </div>
                  </div>
                ))}
                {!current && (
                  <p>
                    {change.type === 'clock'
                      ? '这轮专注已结束或切换。'
                      : '记录已移除或移出工作区。'}
                  </p>
                )}
                {current && change.type === 'task' && (
                  <button
                    type="button"
                    className="link blue"
                    onClick={() =>
                      ui({ dialog: { kind: 'task', id: change.key } })
                    }
                  >
                    打开任务
                  </button>
                )}
              </article>
            )
          })}
        </details>
      ))}
      {!rows.length && <p>没有匹配的操作记录</p>}
      {rows.length > count && (
        <button onClick={() => more(count + 12)}>查看更多</button>
      )}
      {ask ? (
        <div className="dayOps">
          <p>清除上方列表的全部执行记录？原任务和进展保留。</p>
          <button disabled={job.busy} onClick={() => confirm(false)}>
            取消
          </button>
          <button
            disabled={job.sending}
            className="red"
            onClick={() =>
              void job.submit(
                (w) => {
                  const ids = new Set(all.map(([id]) => id))
                  const operations = Object.fromEntries(
                    Object.entries(w.operations || {}).filter(
                      ([k]) => !ids.has(k),
                    ),
                  )
                  return {
                    data: { ...w, operations },
                    matches: (s) => all.every(([k]) => !s.operations?.[k]),
                  }
                },
                () => {
                  notify('操作记录已清空')
                  confirm(false)
                },
              )
            }
          >
            {job.waiting ? '检查保存结果' : '确认清除'}
          </button>
          {job.error && <span role="alert">{job.error}</span>}
        </div>
      ) : (
        <button className="link" onClick={() => confirm(true)}>
          清除全部执行记录
        </button>
      )}
    </section>
  )
}
export function AssistantInbox() {
  const rows = useSuggestions((s) => s.rows)
  const pending = rows.filter((r) => r.state === 'pending')
  return (
    <section className="assistantInbox">
      <p>
        {pending.length
          ? '核对每一项后再执行。建议只保留到今天结束或当前窗口关闭。'
          : '暂无待确认的建议。在 Windows 版设置里连接助手后，可在这里核对建议。'}
      </p>
      {pending.map((row) => (
        <SuggestionCard row={row} key={row.id} />
      ))}
      <OperationLog />
      {rows.some((r) => r.state !== 'pending') && (
        <details>
          <summary>已处理</summary>
          {rows
            .filter((r) => r.state !== 'pending')
            .reverse()
            .map((r) => (
              <p key={r.id}>
                {r.state === 'applied' ? '已保存' : '已忽略'} ·{' '}
                {assistantNames[r.client]} · {r.preview.heading}
              </p>
            ))}
        </details>
      )}
    </section>
  )
}
