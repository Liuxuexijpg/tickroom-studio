import { useEffect, useState, useRef } from 'react'
import { Icon } from '../../../components/Icon'
import { cloud, useCloud, api, HttpError } from '../../../store/cloud'
import { useWorkspace, notify } from '../../../store/workspace'
import { CloudLauncher } from '../../cloud/CloudLauncher'
import {
  activeRun,
  feeds,
  labelDays,
  maxPlans,
  runStates,
  type DigestList,
  type DigestPlan,
  type PlanView,
} from '../../../domain/learningDigest'
import { PlanEditor } from './PlanEditor'
import { DigestReader } from './DigestReader'
import '../../../styles/digests.css'

function reason(e: unknown) {
  if (e instanceof HttpError) {
    if (e.status === 401) return '登录已过期，请重新登录个人云。'
    if (e.status === 403) return '学习日报仅对个人云机主开放。'
    if (e.reason === 'duplicate_name') return '已有同名订阅，请换个名称。'
    if (e.reason === 'max_plans')
      return '已有 ' + maxPlans + ' 份订阅，请先移除不用的订阅。'
    if (e.reason === 'already_run')
      return '今天已经提交过，或订阅在别处更新了。已刷新记录，请核对。'
    if (e.status === 409)
      return '记录已在其他窗口变更，已刷新。请重新打开订阅再试。'
    if (e.status === 422) return '请检查订阅信息。'
  }
  return '暂时无法连接学习日报。请检查网络并确认个人云已经升级。'
}
export function LearningDigest() {
  const preview = useWorkspace((s) => !!s.preview)
  const account = useCloud((s) => s.account)
  const identity = useCloud((s) => s.identity)
  if (preview) return <p className="empty">退出示例后可查看个人学习日报。</p>
  if (!cloud)
    return (
      <div className="digestLocal">
        <section className="surface">
          <div className="digestStandby">
            <Icon name="clock" />
            <h2>让个人云按时送来学习日报</h2>
            <p>
              在个人云的「学习中心 →
              学习日报」选择来源和时间。服务器会收集模型、项目与论文，用
              DeepSeek 归纳并存入 Obsidian。电脑关机时也能运行。
            </p>
          </div>
        </section>
        <CloudLauncher />
      </div>
    )
  if (account !== 1)
    return (
      <p className="empty">
        学习日报使用机主的模型连接和笔记库，仅机主可管理和查看。
      </p>
    )
  return <SubscriptionDesk key={identity} />
}
type Prompt = {
  kind: 'remove' | 'run' | 'enable'
  plan: PlanView
  retry?: string
}
function SubscriptionDesk() {
  const layout = useRef<HTMLDivElement>(null)
  const history = useRef<HTMLElement>(null)
  const [manage, setManage] = useState(false)
  const [book, setBook] = useState<DigestList>()
  const [limit, setLimit] = useState(30)
  const [reload, setReload] = useState(0)
  const [selected, select] = useState('')
  const [opened, open] = useState('')
  const [editing, edit] = useState<PlanView | 'new'>()
  const [question, ask] = useState<Prompt>()
  const [busy, working] = useState(false)
  const [failure, fail] = useState('')
  const [error, warn] = useState('')
  const refresh = () => setReload((x) => x + 1)
  useEffect(() => {
    let current = true,
      timer: ReturnType<typeof setTimeout> | undefined
    const load = async () => {
      let delay = 60000
      if (!document.hidden || !book) {
        try {
          const view = await api<DigestList>('digests?limit=' + limit)
          if (!current) return
          setBook(view)
          fail('')
          if (
            view.runs.some((r) => activeRun(r.state) || r.archive === 'pending')
          )
            delay = 2000
        } catch (e) {
          if (current) fail(reason(e))
        }
      }
      if (current) timer = setTimeout(load, delay)
    }
    void load()
    const visible = () => {
      if (!document.hidden) refresh()
    }
    document.addEventListener('visibilitychange', visible)
    return () => {
      current = false
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', visible)
    }
  }, [reload, limit])
  function reset() {
    ask(undefined)
    warn('')
  }
  function editor(plan?: PlanView) {
    reset()
    edit(plan || 'new')
  }
  async function change(work: () => Promise<void>) {
    if (busy) return
    working(true)
    warn('')
    try {
      await work()
      ask(undefined)
    } catch (e) {
      warn(reason(e))
    } finally {
      working(false)
      refresh()
    }
  }
  async function generate(
    plan: { id: string; revision: string },
    retry?: string,
  ) {
    const r = await api<{ id: string }>('digests/runs', 'POST', {
      id: plan.id,
      revision: plan.revision,
      retry,
    })
    select(plan.id)
    open(r.id)
    notify('已提交个人云，生成时可以离开本页')
  }
  async function save(config: DigestPlan, run: boolean, record?: PlanView) {
    const updated = await api<{ id: string; revision: string }>(
      'digests/plans',
      'POST',
      { id: record?.id, revision: record?.revision, config },
    )
    edit(undefined)
    select(updated.id)
    open('')
    setManage(false)
    if (run) await generate(updated)
    else
      notify(config.enabled ? '订阅已保存，定时生成已开启' : '已保存为手动订阅')
  }
  async function perform(q: Prompt) {
    const { id, revision, config } = q.plan
    if (q.kind === 'enable')
      return save({ ...config, enabled: true }, false, q.plan)
    if (q.kind === 'run') return generate(q.plan, q.retry)
    await api('digests/plans', 'DELETE', { id, revision })
    select('')
    open('')
    notify('已删除订阅，已有日报和笔记会保留')
  }
  if (!book)
    return (
      <section className="surface digestStandby">
        <p>{failure || '正在读取订阅和日报…'}</p>
        {failure && <button onClick={refresh}>重试</button>}
      </section>
    )
  if (editing)
    return (
      <PlanEditor
        book={book}
        plan={editing === 'new' ? undefined : editing}
        error={error || failure}
        onRefresh={refresh}
        close={() => {
          edit(undefined)
          warn('')
        }}
        saving={busy}
        onSave={(v, run) =>
          void change(() =>
            save(v, run, editing === 'new' ? undefined : editing),
          )
        }
      />
    )
  const chosen = book.runs.find((r) => r.id === opened)
  const current = book.runs.find(
    (r) => r.state === 'complete' && r.day === book.today,
  )
  const planId =
    chosen?.planId ||
    (book.plans.some((p) => p.id === selected) ? selected : undefined) ||
    current?.planId ||
    book.runs[0]?.planId ||
    book.plans[0]?.id
  const plan = book.plans.find((p) => p.id === planId)
  const run = chosen || book.runs.find((r) => r.planId === planId)
  const today = book.runs.find(
    (r) => r.day === book.today && r.planId === planId,
  )
  const retry =
    today && (today.state === 'failed' || today.state === 'empty')
      ? today.id
      : undefined
  const generating = today && activeRun(today.state)
  const clock = book.zone === 'Asia/Shanghai' ? '北京时间' : book.zone
  const cap = book.plans.length >= maxPlans
  if (!book.plans.length && !book.runs.length)
    return (
      <section className="surface digestWelcome">
        <div>
          <span className="digestSymbol">
            <Icon name="book" />
          </span>
          <h2>订一份自己的技术早报</h2>
          <p>
            选择关注的模型、项目和研究方向。个人云按时收集公开资料，保留原文链接，还能把中文摘要存进
            Obsidian。
          </p>
          <button className="primary" onClick={() => editor()}>
            <Icon name="plus" />
            新建订阅
          </button>
          <small>默认仅手动生成，开启定时后电脑关机也能出报。</small>
        </div>
        <div className="digestCatalog">
          <h3>可以关注这些来源</h3>
          {Object.values(feeds).map((f) => (
            <div key={f.label}>
              <b>{f.label}</b>
              <span>{f.detail}</span>
            </div>
          ))}
        </div>
        {failure && <p role="alert">{failure}</p>}
      </section>
    )
  const reading = run?.state === 'complete'
  function readRun(id: string, planId: string) {
    reset()
    open(id)
    select(planId)
    setManage(false)
    requestAnimationFrame(() =>
      layout.current?.scrollIntoView({ block: 'start' }),
    )
  }
  return (
    <div
      ref={layout}
      className={'digestLayout' + (reading && !manage ? ' digestReading' : '')}
    >
      {reading && (
        <nav className="digestMobile" aria-label="日报导航">
          <button
            aria-expanded={manage}
            className="link"
            disabled={busy}
            onClick={() => {
              reset()
              setManage(!manage)
            }}
          >
            <Icon name="settings" />
            {manage ? '收起管理' : '订阅管理'}{' '}
            <small>{book.plans.length}</small>
          </button>
          {plan &&
            !manage &&
            (plan.config.enabled ? (
              <small>下次 {plan.next?.slice(5)}</small>
            ) : (
              <button
                className="link"
                disabled={busy}
                onClick={() => {
                  reset()
                  setManage(true)
                  ask({ kind: 'enable', plan })
                }}
              >
                开启定时
              </button>
            ))}
          <button
            className="link"
            onClick={() => history.current?.scrollIntoView({ block: 'start' })}
          >
            往期 <Icon name="chev" />
          </button>
        </nav>
      )}
      <aside className="digestRail">
        <section className="surface digestPlans">
          <header>
            <h3>
              我的订阅 <small>{book.plans.length}</small>
            </h3>
            <button
              disabled={cap || busy}
              title={cap ? '最多 ' + maxPlans + ' 份订阅' : ''}
              className="link"
              onClick={() => editor()}
            >
              <Icon name="plus" />
              新建订阅
            </button>
          </header>
          <div className="digestPlanItems">
            {book.plans.map((p) => (
              <button
                type="button"
                className="digestPlan"
                key={p.id}
                aria-pressed={plan?.id === p.id}
                disabled={busy}
                onClick={() => {
                  reset()
                  select(p.id)
                  open('')
                }}
              >
                <span>
                  <b>{p.config.name}</b>
                  {p.config.enabled ? <i>定时</i> : <small>手动</small>}
                </span>
                <small>
                  {p.config.enabled
                    ? labelDays(p.config.days) + ' · ' + p.config.time
                    : '未开启定时'}
                  　·　{p.config.sources.length} 个来源
                </small>
              </button>
            ))}
          </div>
        </section>
        <section ref={history} className="surface digestHistory">
          <header>
            <h3>往期日报</h3>
            <button className="link" aria-label="刷新日报" onClick={refresh}>
              刷新
            </button>
          </header>
          {!book.runs.length && (
            <p className="help">第一期生成后可以在这里回看。</p>
          )}
          <div className="digestHistoryList">
            {book.runs.map((r) => (
              <button
                key={r.id}
                aria-pressed={r.id === run?.id}
                onClick={() => readRun(r.id, r.planId)}
              >
                <time>{r.day === book.today ? '今天' : r.day.slice(5)}</time>
                <span>
                  <b>{r.name}</b>
                  <small>
                    {r.day} ·{' '}
                    {r.state === 'complete'
                      ? r.count + ' 条'
                      : runStates[r.state]}
                  </small>
                </span>
              </button>
            ))}
            {book.more && limit < 500 && (
              <button
                className="link"
                onClick={() => setLimit((n) => Math.min(n + 30, 500))}
              >
                加载更多
              </button>
            )}
          </div>
        </section>
      </aside>
      <div className="digestMain">
        {plan && (
          <section className="surface digestPlanTools">
            <div className="digestPlanLine">
              <div>
                <b>
                  {!reading || plan.config.name !== run.name
                    ? plan.config.name
                    : plan.next
                      ? '下次 ' + plan.next
                      : '定时已关闭'}
                </b>
                <small>
                  {!reading || plan.config.name !== run.name
                    ? plan.next
                      ? '下次 ' + plan.next + ' · ' + clock
                      : '定时已关闭'
                    : labelDays(plan.config.days) +
                      ' ' +
                      plan.config.time +
                      ' · ' +
                      clock}
                  　·　{plan.config.summarize ? 'DeepSeek' : '原文摘录'}
                </small>
              </div>
              <div className="digestToolButtons">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => editor(plan)}
                >
                  <Icon name="settings" />
                  编辑
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    reset()
                    if (plan.config.enabled)
                      void change(() =>
                        save({ ...plan.config, enabled: false }, false, plan),
                      )
                    else ask({ kind: 'enable', plan })
                  }}
                >
                  {plan.config.enabled ? '暂停定时' : '开启定时'}
                </button>
                {today && !retry ? (
                  <button
                    disabled={busy || !!generating || today.id === run?.id}
                    type="button"
                    onClick={() => readRun(today.id, plan.id)}
                  >
                    <Icon name={generating ? 'clock' : 'check'} />
                    {generating
                      ? runStates[today.state]
                      : today.id === run?.id
                        ? '今日已生成'
                        : '查看今天'}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    className="primary"
                    onClick={() => {
                      reset()
                      ask({ kind: 'run', plan, retry })
                    }}
                  >
                    <Icon name="play" />
                    {retry ? '重试生成' : '立即生成'}
                  </button>
                )}
                <button
                  className="link digestDelete"
                  disabled={busy}
                  aria-label="删除订阅"
                  title="删除订阅"
                  onClick={() => {
                    reset()
                    ask({ kind: 'remove', plan })
                  }}
                >
                  <Icon name="trash" />
                </button>
              </div>
            </div>
            {question && (
              <div
                role="region"
                aria-label="确认操作"
                className="digestConfirm"
              >
                <p>
                  {question.kind === 'remove'
                    ? '删除「' +
                      question.plan.config.name +
                      '」后不再定时生成。已提交的任务、往期日报和 Obsidian 笔记会保留。'
                    : (question.kind === 'enable'
                        ? '按' +
                          clock +
                          ' ' +
                          labelDays(question.plan.config.days) +
                          ' ' +
                          question.plan.config.time +
                          ' 运行，下一时段生效。'
                        : '现在生成今天这期，今天不再重复运行。') +
                      (question.plan.config.summarize
                        ? '每期至多调用一次个人云 DeepSeek，可能计费。'
                        : '仅提取公开资料。') +
                      (question.plan.config.archive
                        ? '同时新建 Obsidian 笔记。'
                        : '仅存入个人云。')}
                </p>
                <button disabled={busy} onClick={reset}>
                  取消
                </button>
                <button
                  disabled={busy}
                  className={question.kind === 'remove' ? 'danger' : 'primary'}
                  onClick={() => void change(() => perform(question))}
                >
                  {question.kind === 'remove'
                    ? '确认删除'
                    : question.kind === 'enable'
                      ? '确认开启'
                      : '确认生成'}
                </button>
              </div>
            )}
          </section>
        )}
        {(failure || error) && (
          <div className="digestError" role="alert">
            {error || failure}{' '}
            <button
              onClick={() => {
                reset()
                refresh()
              }}
            >
              刷新
            </button>
          </div>
        )}
        <section className="surface digestPaper">
          {run ? (
            <DigestReader
              key={run.id}
              run={run}
              pending={busy}
              exportNote={() =>
                void change(async () => {
                  await api('digests/archive', 'POST', { id: run.id })
                  notify('正在写入 Obsidian')
                })
              }
            />
          ) : (
            <div className="digestStandby">
              <Icon name="book" />
              <h2>第一期还没生成</h2>
              <p>
                {plan?.config.sources.map((s) => feeds[s].label).join('、')}
              </p>
              <p>
                可点「立即生成」
                {plan?.next ? '，也可以等待下一个定时时段。' : '，或开启定时。'}
              </p>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
