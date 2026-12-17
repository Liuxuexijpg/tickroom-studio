import { useEffect, useRef, useState, type FormEvent } from 'react'
import { pages } from '../../domain/model'
import {
  issueBook,
  emptyBook,
  recordChange,
  issueMarkdown,
  issueStatuses,
  feedbackTypes,
  impactLabels,
  latest,
  type FeedbackChange,
  type IssueBook,
  type IssueStatus,
} from '../../domain/feedback'
import { dateKey } from '../../domain/dates'
import { unwrap } from '../../domain/desktop'
import { cloud, api, HttpError } from '../../store/cloud'
import { desktop, notify, useUI } from '../../store/workspace'
import { version } from '../../../package.json'

async function feedback(change?: FeedbackChange) {
  if (cloud)
    return issueBook.parse(
      await api('feedback', change ? 'PATCH' : 'GET', change),
    )
  if (desktop) return unwrap(await desktop.feedback(change))
  const key = 'tickroom.feedback.v1'
  const raw = localStorage.getItem(key)
  const book = raw ? issueBook.parse(JSON.parse(raw)) : emptyBook()
  if (!change) return book
  const next = recordChange(book, change, version)
  localStorage.setItem(key, JSON.stringify(next))
  return next
}
const when = (at: string) =>
  new Date(at).toLocaleString('zh-CN', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    year: 'numeric',
    hour12: false,
  })
export function Feedback() {
  const [book, setBook] = useState<IssueBook>()
  const [number, show] = useState(0)
  const [query, search] = useState('')
  const [scope, filter] = useState('all')
  const [error, warn] = useState('')
  const [comment, write] = useState('')
  const [conflict, stale] = useState(false)
  const [status, choose] = useState<IssueStatus>('open')
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const page = useUI((s) => s.page)
  const current = book?.items.find((i) => i.number === number)
  const items =
    book?.items
      .slice()
      .sort((a, b) => latest(b).at.localeCompare(latest(a).at)) || []
  const visible = items.filter(
    (i) =>
      (scope === 'all' || latest(i).status === scope) &&
      [
        '#' + i.number,
        i.title,
        i.area,
        i.description,
        ...i.history.map((h) => h.text),
      ]
        .join('\n')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  )
  function open(id: number, data = book) {
    show(id)
    warn('')
    write('')
    stale(false)
    choose(
      id > 0 && data?.items[id - 1]
        ? latest(data.items[id - 1]).status
        : 'open',
    )
  }
  async function request(change?: FeedbackChange) {
    if (pending.current) return
    setBusy(true)
    pending.current = true
    warn('')
    try {
      const data = await feedback(change)
      setBook(data)
      stale(false)
      if (change) {
        open(change.kind === 'create' ? data.items.length : change.number, data)
        notify(change.kind === 'create' ? '反馈已记录' : '进度已更新')
      } else if (number > 0 && data.items[number - 1])
        choose(latest(data.items[number - 1]).status)
    } catch (err) {
      if (
        (err instanceof HttpError && err.status === 409) ||
        (err instanceof Error && err.message.includes('别处更新'))
      ) {
        stale(true)
        warn('其他设备已提交新记录，请先刷新核对。这里的输入会保留。')
      } else if (err instanceof HttpError && err.status === 401)
        warn('登录已过期，请先重新登录。')
      else if (err instanceof HttpError && err.status === 422)
        warn('请检查反馈内容与状态，或导出反馈后检查容量。')
      else warn('未能确认反馈已保存。请刷新核对后再提交，避免重复。')
    } finally {
      setBusy(false)
      pending.current = false
    }
  }
  useEffect(() => {
    void request()
  }, [])
  function download() {
    const raw = visible.map(issueMarkdown).join('\n\n')
    const a = document.createElement('a')
    a.href = URL.createObjectURL(
      new Blob(['# 刻间 · 反馈记录\n\n', raw], {
        type: 'text/markdown;charset=utf-8',
      }),
    )
    a.download = '刻间反馈-' + dateKey() + '.md'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1500)
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!book || busy || conflict) return
    const form = new FormData(e.currentTarget)
    const val = (k: string) => String(form.get(k) || '').trim()
    if (current)
      void request({
        kind: 'comment',
        revision: book.revision,
        number,
        status,
        text: comment.trim(),
      })
    else if (val('title'))
      void request({
        kind: 'create',
        revision: book.revision,
        title: val('title'),
        area: val('area'),
        description: val('description'),
        type: val('type') as keyof typeof feedbackTypes,
        priority: val('priority') as keyof typeof impactLabels,
      })
    else warn('请填写简短标题。')
  }
  const location = cloud
    ? '个人云 · 账号独立保存'
    : desktop
      ? '本机 · 独立文件 feedback.json'
      : '当前浏览器 · 请导出留存'
  return (
    <section className="issueDesk">
      <div className="issueTop">
        {number !== 0 ? (
          <button type="button" onClick={() => open(0)}>
            ← 全部反馈
          </button>
        ) : (
          <b>
            {items.filter((i) => latest(i).status !== 'closed').length} 条待跟踪
          </b>
        )}
        <button disabled={busy} onClick={() => void request()}>
          {busy ? '载入中…' : '刷新'}
        </button>
        {number === 0 && (
          <button
            className="primary"
            disabled={!book || busy}
            onClick={() => open(-1)}
          >
            ＋ 提反馈
          </button>
        )}
      </div>
      <p className="help">
        {location} · 不公开到 GitHub，不自动附带工作区或日志。
      </p>
      {error && (
        <p role="alert" className="red">
          {error}
        </p>
      )}
      {number === 0 && book && (
        <>
          <div className="ideaFilters">
            <input
              type="search"
              value={query}
              placeholder="搜索编号、标题、模块或进度"
              aria-label="搜索反馈"
              onChange={(e) => search(e.target.value)}
            />
            <select
              value={scope}
              aria-label="筛选反馈状态"
              onChange={(e) => filter(e.target.value)}
            >
              <option value="all">全部状态</option>
              {Object.entries(issueStatuses).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}（{items.filter((i) => latest(i).status === k).length}）
                </option>
              ))}
            </select>
          </div>
          <div className="issueList">
            {visible.map((i) => (
              <button key={i.number} onClick={() => open(i.number)}>
                <span className={'statePill ' + latest(i).status}>
                  {issueStatuses[latest(i).status]}
                </span>
                <span>
                  <strong>
                    #{i.number}　{i.title}
                  </strong>
                  <small>
                    {i.area} · {impactLabels[i.priority]}优先 ·{' '}
                    {when(latest(i).at)}
                  </small>
                </span>
              </button>
            ))}
            {!visible.length && (
              <div className="ideaEmpty">
                {items.length
                  ? '没有匹配的反馈'
                  : '想到一个改进，或遇到一个问题？先用一句话记下来。'}
              </div>
            )}
          </div>
          <button onClick={download} disabled={!visible.length}>
            导出当前结果（{visible.length}）
          </button>
        </>
      )}
      {number === -1 && (
        <form onSubmit={submit}>
          <label>
            标题
            <input
              autoFocus
              required
              name="title"
              maxLength={120}
              placeholder="一句话说清想改什么"
            />
          </label>
          <div className="two">
            <label>
              所属模块
              <select
                name="area"
                defaultValue={pages.find(([id]) => id === page)?.[2] || '其他'}
              >
                {pages.map(([id, , title]) => (
                  <option key={id}>{title}</option>
                ))}
                <option>其他</option>
              </select>
            </label>
            <label>
              反馈类型
              <select name="type">
                {Object.entries(feedbackTypes).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label>
              优先级
              <select name="priority" defaultValue="medium">
                {Object.entries(impactLabels).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label>
            补充背景
            <textarea
              name="description"
              rows={6}
              maxLength={10000}
              placeholder="当时在做什么？哪一步不方便？你希望得到什么结果？请勿填写账号密码或客户资料。"
            />
          </label>
          <button className="primary" type="submit" disabled={busy || conflict}>
            提交反馈
          </button>
        </form>
      )}
      {current && (
        <form onSubmit={submit}>
          <h2>
            #{current.number}　{current.title}
          </h2>
          <small>
            {current.area} · {feedbackTypes[current.type]} ·{' '}
            {impactLabels[current.priority]}优先级
          </small>
          <p className="issueBody">{current.description}</p>
          <h3>进度记录</h3>
          <ol className="issueLog">
            {current.history.map((h, n) => (
              <li key={n}>
                <b>{issueStatuses[h.status]}</b>{' '}
                <small>
                  {when(h.at)} · {h.version}
                </small>
                {h.text && <p>{h.text}</p>}
              </li>
            ))}
          </ol>
          <label>
            更新状态
            <select
              value={status}
              onChange={(e) => choose(e.target.value as IssueStatus)}
            >
              {Object.entries(issueStatuses)
                .filter(([k]) =>
                  latest(current).status === 'closed'
                    ? ['closed', 'reopened'].includes(k)
                    : k !== 'reopened' || latest(current).status === 'reopened',
                )
                .map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
            </select>
          </label>
          <label>
            追加说明
            <textarea
              maxLength={3000}
              value={comment}
              onChange={(e) => write(e.target.value)}
              placeholder="补充细节、试用结果或未解决的地方…"
            />
          </label>
          <div className="actions">
            <button
              className="primary"
              type="submit"
              disabled={
                busy ||
                conflict ||
                (!comment.trim() && status === latest(current).status)
              }
            >
              记录进度
            </button>
            {['verify', 'closed'].includes(latest(current).status) && (
              <button
                type="button"
                disabled={busy || conflict}
                onClick={() => {
                  const done = latest(current).status === 'verify'
                  void request({
                    kind: 'comment',
                    revision: book!.revision,
                    number,
                    status: done ? 'closed' : 'reopened',
                    text:
                      comment.trim() || (done ? '已确认解决' : '需要继续处理'),
                  })
                }}
              >
                {latest(current).status === 'verify'
                  ? '确认解决并关闭'
                  : '重新打开'}
              </button>
            )}
          </div>
        </form>
      )}
    </section>
  )
}
