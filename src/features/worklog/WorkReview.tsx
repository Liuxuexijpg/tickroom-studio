import { useEffect, useState } from 'react'
import { Icon } from '../../components/Icon'
import { active, sourceName } from '../../domain/selectors'
import {
  workMarks,
  agents,
  type WorkClip,
  type WorkMark,
  type WorkBatch,
} from '../../domain/workCapture'
import {
  applyJournal,
  choicesFor,
  eligibleTasks,
  journalLines,
  recorded,
  workReceipts,
  selectedWork,
  type JournalChoice,
} from '../../domain/workJournal'
import {
  desktop,
  useWorkspace,
  ui,
  notify,
  update,
  confirmWrite,
  retrySave,
  useUI,
  useStorage,
} from '../../store/workspace'
import { cloud, useCloud } from '../../store/cloud'
import { unwrap } from '../../domain/desktop'
import { cloudAddress } from '../../domain/cloudAddress'

import type { Workspace } from '../../domain/model'
import { merge } from '../../domain/cloud'

type Attempt = {
  before: Workspace
  after: Workspace
  owner: string | undefined
  result: ReturnType<typeof applyJournal>
}

type Props = {
  target?: string
  batch: WorkBatch
  clips: WorkClip[]
  back?: () => void
}
export function WorkReview({ batch, clips, back, target }: Props) {
  const live = useWorkspace((s) => s.data)
  const [waiting, setWaiting] = useState<Attempt>()
  // Keep the candidate preview based on the last confirmed data while the
  // optimistic task and report are both waiting for the same receipt.
  const w = waiting?.before || live
  const [rows, setRows] = useState(() =>
    choicesFor(w, batch).map((row) => ({
      ...row,
      selected: !!(!back && row.source && !recorded(w, row, batch.day)),
    })),
  )
  const incoming = !back
  const who = useCloud((s) => s.name)
  const [report, setReport] = useState(true)
  const [error, problem] = useState('')
  const [pending, setPending] = useState(false)
  const [remote, setRemote] = useState(!!target)
  const [opened, targets] = useState<string[]>([])
  const [host, choose] = useState(() =>
    desktop ? target || localStorage.getItem('tickroom.server.url') || '' : '',
  )
  const [notice, tell] = useState('')
  const tasks = eligibleTasks(w)
  const projects = active(w)
  const included = rows.filter((r) => r.selected)
  const completeCount = included.filter((r) => r.mark === 'done').length
  const auto = useStorage((s) => s.info?.autoArchive)
  const known = workReceipts(w, batch.day)
  const doneBefore = journalLines(w, batch.day, batch.day)
  async function refresh() {
    if (!desktop) return
    try {
      const hosts = unwrap(await desktop.workDestinations())
      targets(hosts)
      if (!host && hosts.length === 1) choose(hosts[0])
    } catch {
      problem('未能读取个人云窗口。')
    }
  }
  useEffect(() => {
    document.querySelector('.workCaptureModal .dialogBody')?.scrollTo(0, 0)
    void refresh()
  }, [])
  async function connect() {
    if (!desktop || pending) return
    setPending(true)
    problem('')
    tell('')
    try {
      const origin = unwrap(await desktop.openCloud(cloudAddress(host)))
      localStorage.setItem('tickroom.server.url', origin)
      choose(origin)
      targets([origin])
      tell('请在个人云窗口登录自己的账号，再回到这里发送勾选的候选。')
    } catch (e) {
      problem(e instanceof Error ? e.message : '连接失败')
    } finally {
      setPending(false)
    }
  }
  function change(index: number, patch: Partial<JournalChoice>) {
    setRows((current) =>
      current.map((r, n) => (index === n ? { ...r, ...patch } : r)),
    )
    problem('')
    tell('')
  }
  async function save() {
    if (pending || !included.length) return
    const dialog = useUI.getState().dialog
    let attempt = waiting
    setPending(true)
    problem('')
    tell('')
    try {
      if (remote && desktop) {
        const payload = selectedWork(batch.day, rows)
        const target = cloudAddress(host)
        if (!opened.includes(target)) throw Error('请先打开并登录目标个人云。')
        await desktop.sendWork(target, payload).then(unwrap)
        tell('已送到个人云窗口，请在该窗口确认写入。这里没有写入本机任务。')
        return
      }
      if (useWorkspace.getState().preview) throw Error('请退出示例后再试。')
      if (!attempt) {
        if (incoming && (!cloud || useCloud.getState().phase !== 'ready'))
          throw Error('请等个人云同步完成再试。')
        const before = useWorkspace.getState().data
        const result = applyJournal(before, batch.day, rows, report)
        update(() => result.data)
        attempt = {
          before,
          after: useWorkspace.getState().data,
          owner: useCloud.getState().identity,
          result,
        }
        setWaiting(attempt)
      } else if (cloud && attempt.owner !== useCloud.getState().identity) {
        throw Error('账号已更换，请重新核对收件人。')
      } else if (!cloud && useStorage.getState().unsaved) {
        retrySave()
      }
      const { result } = attempt
      const refs = included.flatMap((x) => x.refs)
      await confirmWrite((saved) => {
        const committed = workReceipts(saved, batch.day)
        return (
          refs.every((id) => committed.has(id)) &&
          (!result.report ||
            saved.reports[result.report] === result.data.reports[result.report])
        )
      })
      if (useUI.getState().dialog === dialog) ui({ dialog: null })
      let text =
        '已记录 ' +
        result.count +
        ' 项工作' +
        (result.report ? ' · 工作日报已存入档案' : '')
      if (result.report && desktop && auto) {
        try {
          unwrap(await desktop.exportReport(result.report))
          text += ' · 已另存 Markdown'
        } catch {
          text += ' · Markdown 写入失败，可在档案重试'
        }
      }
      notify(text)
    } catch (e) {
      // A rejected operation can be corrected here. For uncertain network
      // outcomes keep its original id and verify the receipt on retry.
      if (
        attempt &&
        cloud &&
        useCloud.getState().phase === 'failed' &&
        attempt.owner === useCloud.getState().identity &&
        !useWorkspace.getState().preview
      ) {
        const current = useWorkspace.getState().data
        const undo =
          current === attempt.after
            ? attempt.before
            : merge(attempt.after, attempt.before, current)
        if (undo) {
          update(() => undo)
          setWaiting(undefined)
        }
      }
      problem(e instanceof Error ? e.message : '保存失败，请核对选择。')
    } finally {
      setPending(false)
    }
  }
  return (
    <div className="workCapture">
      <form
        hidden
        data-unsaved={!!included.length && !notice}
        onSubmit={(e) => e.preventDefault()}
      />
      <header className="workIntro">
        <div>
          <span>
            {batch.day} · {incoming ? '个人云 / ' + who : '确认前不会写入'}
          </span>
          <h3>核对 {rows.length} 项工作</h3>
        </div>
        {back && (
          <button
            type="button"
            className="link"
            disabled={pending || !!waiting}
            onClick={() => {
              if (
                !included.length ||
                confirm('返回片段会放弃当前候选的修改，继续吗？')
              )
                back()
            }}
          >
            返回片段
          </button>
        )}
      </header>
      {back && (
        <div className="workDestination" inert={pending || !!waiting}>
          <b>记录到</b>
          <button
            type="button"
            aria-pressed={!remote}
            onClick={() => {
              setRemote(false)
              problem('')
              tell('')
              setRows((items) =>
                items.map((r) =>
                  recorded(w, r, batch.day) ? { ...r, selected: false } : r,
                ),
              )
            }}
          >
            本机工作区
          </button>
          <button
            type="button"
            aria-pressed={remote}
            onClick={() => {
              setRemote(true)
              problem('')
              tell('')
              void refresh()
            }}
          >
            个人云
          </button>
        </div>
      )}
      {remote ? (
        <div className="workRemote" inert={pending || !!waiting}>
          <div>
            <input
              type="url"
              aria-label="目标个人云"
              value={host}
              list="opened-clouds"
              placeholder="https://你的服务器"
              onChange={(e) => {
                choose(e.target.value)
                problem('')
                tell('')
              }}
            />
            <datalist id="opened-clouds">
              {opened.map((h) => (
                <option key={h} value={h} />
              ))}
            </datalist>
            <button type="button" disabled={pending || !host} onClick={connect}>
              打开个人云
            </button>
          </div>
          <small>
            只把勾选的标题、摘要、状态、手填用时、日期和防重复编号送到该个人云窗口。请核对地址，并在那里选择项目、任务和确认写入。不会发送原始片段。
          </small>
        </div>
      ) : (
        <p className="workNotice">
          可新建任务，或关联原任务并更新进度。请核对完成状态。标记已完成会结束该任务的计时，重复任务会按原规则安排下一次。
        </p>
      )}
      <div className="selectionList" inert={pending || !!waiting}>
        {rows.map((row, n) => {
          const saved = !remote && recorded(w, row, batch.day, known)
          const prior =
            saved && 'removed' in saved && saved.removed && row.reattach
              ? undefined
              : saved
          const overlap =
            !remote && !prior && row.refs.some((id) => known.has(id))
          const related = clips.filter((c) => row.refs.includes(c.ref))
          const linked = !remote && row.task
          return (
            <section
              className={'workChoice' + (row.selected ? ' picked' : '')}
              key={row.refs.join('-')}
            >
              <div className="pickWork">
                <input
                  type="checkbox"
                  aria-label={'选择工作 ' + (n + 1)}
                  disabled={!!prior || pending}
                  checked={row.selected}
                  onChange={(e) => change(n, { selected: e.target.checked })}
                />
                <input
                  aria-label={'任务名称 ' + (n + 1)}
                  value={linked ? linked.title : row.title}
                  maxLength={100}
                  readOnly={!!linked || !!prior}
                  onChange={(e) => change(n, { title: e.target.value })}
                />
                <select
                  className={'mark-' + row.mark}
                  aria-label={'进度 ' + (n + 1)}
                  disabled={!!prior}
                  value={row.mark}
                  onChange={(e) =>
                    change(n, { mark: e.target.value as WorkMark })
                  }
                >
                  {Object.entries(workMarks).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <textarea
                aria-label={'工作摘要 ' + (n + 1)}
                rows={2}
                maxLength={500}
                readOnly={!!prior}
                value={row.summary}
                onChange={(e) => change(n, { summary: e.target.value })}
              />
              {!prior && (
                <label className="journalMinutes">
                  实际用时
                  <input
                    aria-label={'实际用时 ' + (n + 1)}
                    type="number"
                    min="1"
                    max="1440"
                    placeholder="选填"
                    value={row.minutes ?? ''}
                    onChange={(e) =>
                      change(n, {
                        minutes: e.target.value
                          ? Number(e.target.value)
                          : undefined,
                      })
                    }
                  />
                  分钟 · 不增加专注时长
                </label>
              )}
              {overlap && (
                <small>
                  这项归纳包含已记录的片段。请把摘要改为本次新增进展，已记录的编号不会重复保存。
                </small>
              )}
              {prior ? (
                <small>
                  已记录在「{prior.title}」，不会重复写入。
                  {'removed' in prior && prior.removed && (
                    <button
                      type="button"
                      className="link blue"
                      onClick={() =>
                        change(n, {
                          reattach: true,
                          task: undefined,
                          selected: false,
                          source: '',
                        })
                      }
                    >
                      重新关联这段进展
                    </button>
                  )}
                </small>
              ) : (
                !remote && (
                  <div className="mapWork">
                    {!row.source && (
                      <strong className="red">
                        请核对同名项和项目归属，选择后再写入
                      </strong>
                    )}
                    <select
                      aria-label={'归属项目 ' + (n + 1)}
                      value={row.source}
                      onChange={(e) =>
                        change(n, { source: e.target.value, task: undefined })
                      }
                    >
                      <option disabled value="">
                        待选项目
                      </option>
                      <option value="work">工作杂活</option>
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label={'关联已有任务 ' + (n + 1)}
                      value={row.task?.id || ''}
                      onChange={(e) => {
                        const task = tasks.find((t) => t.id === e.target.value)
                        change(n, { task, source: task?.source || row.source })
                      }}
                    >
                      <option value="">新建今日任务</option>
                      {tasks.map((t) => (
                        <option key={t.id} value={t.id}>
                          关联 · {sourceName(w, t.source)} / {t.title}
                        </option>
                      ))}
                    </select>
                  </div>
                )
              )}
              {linked && (
                <small>
                  沿用原任务的名称、项目和截止日。当前状态为
                  {linked.status === 'waiting'
                    ? '等待中'
                    : workMarks[linked.status]}
                  ，确认后将更新状态并追加记录。
                </small>
              )}
              {!!related.length && (
                <details className="workEvidence">
                  <summary>
                    查看依据 ·{' '}
                    {related
                      .map((c) => agents[c.source] + ' ' + c.time)
                      .join('、')}
                  </summary>
                  {related.map((c) => (
                    <p key={c.ref}>
                      {c.request}
                      {c.reply && (
                        <>
                          <br />
                          {c.reply}
                        </>
                      )}
                    </p>
                  ))}
                </details>
              )}
            </section>
          )
        })}
      </div>
      {!remote && (
        <>
          <label className="journalCheck">
            <input
              type="checkbox"
              disabled={pending || !!waiting}
              checked={report}
              onChange={(e) => setReport(e.target.checked)}
            />
            同时存入「复盘与档案 → 工作日报」{auto ? '并另存 Markdown' : ''}
          </label>
          {report && (
            <details className="journalPreview">
              <summary>查看日报内容 · 保留已有稿件</summary>
              <h4>{batch.day} · 工作日报</h4>
              {doneBefore.map((s, n) => (
                <p key={'o' + n}>{s}</p>
              ))}
              {included.map((r, n) => (
                <p key={n}>
                  【{workMarks[r.mark]}】{sourceName(w, r.source)} /{' '}
                  {r.task?.title || r.title}　{r.summary}
                  {r.minutes ? ' · ' + r.minutes + ' 分钟' : ''}
                </p>
              ))}
              {!included.length && !doneBefore.length && (
                <small>勾选候选后将在这里预览日报内容。</small>
              )}
            </details>
          )}
        </>
      )}
      <footer className="workFooter">
        {error && <p role="alert">{error}</p>}
        {notice && <p role="status">{notice}</p>}
        <div className="workActions">
          <span>
            已选 {included.length} 项 · 完成 {completeCount} 项
          </span>
          <button
            className="primary"
            type="button"
            disabled={
              !included.length ||
              pending ||
              (!remote && included.some((r) => !r.source)) ||
              (remote && !opened.includes(host))
            }
            onClick={save}
          >
            {pending
              ? '正在处理…'
              : waiting
                ? '重新确认保存结果'
                : remote
                  ? '送到个人云确认'
                  : report
                    ? '写入任务和日报'
                    : '写入任务'}
          </button>
        </div>
      </footer>
    </div>
  )
}
