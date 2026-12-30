import { useEffect, useState } from 'react'
import { Icon } from '../../../components/Icon'
import {
  openPractice,
  ui,
  notify,
  useWorkspace,
} from '../../../store/workspace'
import { api } from '../../../store/cloud'
import { downloadReport } from '../../ai/ReportDraft'
import { useDeviceVault } from '../../notes/useObsidian'
import { noteUrl } from '../../../domain/obsidian'
import {
  activeRun,
  digestMarkdown,
  feedName,
  feedResults,
  feeds,
  formatMoment,
  problems,
  reportModes,
  runStates,
  sourceIssue,
  type DigestRun,
  type RunDetail,
  type Feed,
} from '../../../domain/learningDigest'
import { FeedIcon } from './PlanEditor'

function Checks({ run }: { run: DigestRun }) {
  const failed = run.checks.filter(sourceIssue)
  const mirror = run.checks.some((c) => c.mirror)
  if (!run.checks.length) return null
  return (
    <details className="digestChecks" open={!!failed.length || !run.count}>
      <summary>
        {run.checks.length} 个来源 · {run.count} 条入选
        {mirror ? ' · Hugging Face 经 hf-mirror.com' : ''}
        {failed.length ? ' · ' + failed.length + ' 个异常' : ''}
      </summary>
      <div>
        {run.checks.map((c) => (
          <p key={c.source}>
            <span>{feedName(c)}</span>
            <span className={sourceIssue(c) ? 'amber' : ''}>
              {c.count
                ? '入选 ' + c.count + ' / ' + c.found
                : feedResults[c.result]}
            </span>
          </p>
        ))}
      </div>
    </details>
  )
}

function Archive({
  run,
  exportNote,
  pending,
}: {
  run: DigestRun
  exportNote: () => void
  pending: boolean
}) {
  const vault = useDeviceVault()
  if (run.archive === 'written')
    return (
      <div className="digestArchive">
        <div>
          <b>
            <Icon name="check" />
            已存入 Obsidian
          </b>
          <small>{run.file}</small>
        </div>
        {vault && run.file && !window.tickroomInbox && (
          <a className="obsLink" href={noteUrl({ vault, file: run.file })}>
            打开笔记 <Icon name="external" />
          </a>
        )}
      </div>
    )
  if (run.archive === 'pending') return <p role="status">正在存入 Obsidian…</p>
  return (
    <div className="digestArchive">
      <div>
        <b>已保存在个人云</b>
        <small>
          {run.archive === 'conflict'
            ? '存在同名笔记，原文已保留。请先在 Obsidian 中核对并重命名冲突文件。'
            : run.archive === 'unavailable'
              ? '暂时无法写入笔记目录，补写不会再次调用模型。'
              : '本期尚未存入 Obsidian。'}
        </small>
      </div>
      <button disabled={pending} type="button" onClick={exportNote}>
        {run.archive === 'off' ? '存入 Obsidian' : '重试归档'}
      </button>
    </div>
  )
}

export function DigestReader({
  run,
  pending,
  exportNote,
}: {
  run: DigestRun
  pending: boolean
  exportNote: () => void
}) {
  const linked = useWorkspace((s) => s.data.tasks).filter(
    (t) => t.practice?.run === run.id,
  )
  const [response, setResponse] = useState<RunDetail>()
  const [source, filter] = useState<Feed | 'all'>('all')
  const [copy, copyLink] = useState('')
  const [failed, problem] = useState(false),
    [seq, again] = useState(0)
  useEffect(() => {
    if (run.state !== 'complete') return
    let valid = true
    problem(false)
    void api<RunDetail>('digests/runs/' + run.id)
      .then((r) => {
        if (valid) {
          if (r.report) setResponse(r)
          else problem(true)
        }
      })
      .catch(() => {
        if (valid) problem(true)
      })
    return () => {
      valid = false
    }
  }, [run.id, run.state, seq])
  if (activeRun(run.state))
    return (
      <div className="digestStandby" role="status">
        <span className="digestWait">
          <Icon name="clock" />
        </span>
        <h2>{runStates[run.state]}</h2>
        <p>任务在服务器上运行，可以离开这一页。完成后回来查看即可。</p>
      </div>
    )
  if (run.state === 'failed' || run.state === 'empty')
    return (
      <div className="digestStandby">
        <Icon name={run.state === 'failed' ? 'alert' : 'check'} />
        <h2>{runStates[run.state]}</h2>
        <p>
          {run.error
            ? problems[run.error]
            : '所选时段暂无新条目，或资料已经收录。没有调用 DeepSeek，也没有新建空白笔记。'}
        </p>
        <Checks run={run} />
      </div>
    )
  const report = response?.report
  if (failed)
    return (
      <div className="digestStandby">
        <p>未能读取这一期，请检查网络连接。</p>
        <button onClick={() => again((x) => x + 1)}>重新读取</button>
      </div>
    )
  if (!report) return <p className="empty">正在读取日报…</p>
  const { practice, articles } = report
  const prompts = practice && articles[practice.index - 1]
  const rows = articles
    .map((a, i) => ({ ...a, number: i + 1 }))
    .filter((a) => source === 'all' || a.source === source)
  const included = report.checks.filter((c) => c.count)
  const writeTask = (extra = false) => {
    if (!practice || !prompts) return
    ui({
      dialog: {
        kind: 'task',
        source: 'study',
        practice: { run: run.id, day: run.day },
        title: extra
          ? ''
          : practice.text.length <= 88
            ? practice.text
            : '学习练习 · ' + prompts.title.slice(0, 72),
        description:
          practice.text +
          '\n\n' +
          run.day +
          ' · ' +
          run.name +
          '\n' +
          prompts.title +
          '\n' +
          prompts.url,
      },
    })
  }
  const link = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url)
      notify('原文链接已复制')
    } catch {
      copyLink(url)
    }
  }
  return (
    <article className="digestArticle">
      <header>
        <div className="digestDate">
          <time>{report.day}</time>
          <i />
          {reportModes[report.mode]}
          <i />
          {run.manual ? '手动' : '定时'}{' '}
          {formatMoment(report.generated, report.zone).slice(-5)}
        </div>
        <div className="digestHeadline">
          <h2>{report.name}</h2>
          <button
            onClick={() => openPractice(report.name, digestMarkdown(report))}
          >
            <Icon name="spark" />
            提炼练习
          </button>
          <button
            className="link"
            onClick={() =>
              downloadReport(
                report.day + ' · ' + report.name,
                digestMarkdown(report),
              )
            }
          >
            <Icon name="note" />
            下载 .md
          </button>
        </div>
        {run.error && (
          <p className="digestWarning" role="status">
            {problems[run.error]}，本期已保留公开资料摘录。
          </p>
        )}
        <div className="digestLead">
          <b>
            <Icon name={report.mode === 'ai' ? 'spark' : 'note'} />
            今日速读
          </b>
          <p>{report.lead}</p>
        </div>
        <Archive run={run} exportNote={exportNote} pending={pending} />
      </header>
      <div className="digestFilters" role="group" aria-label="按来源阅读">
        <button aria-pressed={source === 'all'} onClick={() => filter('all')}>
          全部 {articles.length}
        </button>
        {included.map((c) => (
          <button
            key={c.source}
            aria-pressed={source === c.source}
            onClick={() => filter(c.source)}
          >
            {feeds[c.source].label} {c.count}
          </button>
        ))}
      </div>
      {rows.map((item, i) => (
        <section key={item.url} className="digestEntry">
          {rows[i - 1]?.source !== item.source && (
            <h3>
              <FeedIcon source={item.source} />
              {feeds[item.source].section}
              {item.source !== 'openai' && item.source !== 'deepmind' && (
                <small>
                  {item.source === 'huggingface' &&
                  report.checks.find((c) => c.source === item.source)?.mirror
                    ? 'Hugging Face · 经 hf-mirror.com'
                    : feeds[item.source].label}
                </small>
              )}
            </h3>
          )}
          <div className="digestRecord">
            <span className="digestOrdinal">
              {String(item.number).padStart(2, '0')}
            </span>
            <div>
              <div className="digestLink">
                <a
                  target="_blank"
                  rel="noopener noreferrer"
                  href={item.url}
                  onClick={(e) => {
                    if (window.tickroomInbox) {
                      e.preventDefault()
                      void link(item.url)
                    }
                  }}
                >
                  {item.title}{' '}
                  <Icon name={window.tickroomInbox ? 'copy' : 'external'} />
                </a>
                <button
                  title="复制原文链接"
                  aria-label={'复制第 ' + item.number + ' 条原文链接'}
                  className="link"
                  onClick={() => void link(item.url)}
                >
                  <Icon name="copy" />
                </button>
              </div>
              {copy === item.url && (
                <input
                  className="digestCopy"
                  readOnly
                  aria-label="原文链接"
                  value={item.url}
                  onFocus={(e) => e.target.select()}
                />
              )}
              <small className="digestMetrics">
                {item.source === 'github' || item.source === 'huggingface'
                  ? '创建'
                  : '发布'}
                于 {item.published}　·　{item.signal}
              </small>
              <p>{item.summary}</p>
              {item.reason && (
                <p className="digestWhy">
                  <b>值得关注</b>
                  {item.reason}
                </p>
              )}
            </div>
          </div>
        </section>
      ))}
      {practice && prompts && (
        <aside className="digestPractice">
          <div>
            <b>
              <Icon name="target" />
              15 分钟练习
            </b>
            <small>
              第 {practice.index} 条 · {feeds[prompts.source].label}
            </small>
          </div>
          <p>{practice.text}</p>
          {linked.map((t) => (
            <section className="practiceResult" key={t.id}>
              <button
                onClick={() => ui({ dialog: { kind: 'task', id: t.id } })}
              >
                {t.done ? '✓ 已完成' : '查看练习'} · {t.title}
              </button>
              <p>
                {t.practice?.result ||
                  (t.done ? '可以打开练习，补一句心得。' : '')}
              </p>
            </section>
          ))}
          <button onClick={() => writeTask(!!linked.length)}>
            <Icon name="plus" />
            {linked.length ? '另建一项练习' : '加入学习任务'}
          </button>
        </aside>
      )}
      {rows.some((i) => i.source === 'arxiv') && (
        <small>arXiv 为预印本，研究结论有待验证。</small>
      )}
      <Checks run={run} />
    </article>
  )
}
