import { missedWork } from '../../domain/candidates'
import { usageClues, usageTime, type UsageView } from '../../domain/usage'
import { newRef } from '../../domain/continuity'
import { workReceipts } from '../../domain/workJournal'
import { useMemo, useEffect, useRef, useState } from 'react'
import { Icon } from '../../components/Icon'
import { dateKey } from '../../domain/dates'
import { unwrap } from '../../domain/desktop'
import {
  agents,
  agentNames,
  localProposal,
  modelInput,
  readProposals,
  redactWork,
  workInstruction,
  type WorkBatch,
  type ScanResult,
  type WorkClip,
} from '../../domain/workCapture'
import { desktop, useWorkspace } from '../../store/workspace'
import { useConnection } from '../ai/connection'
import { InlineModel } from '../ai/ModelSettings'
import { useRequest } from '../ai/useRequest'
import { WorkReview } from './WorkReview'
import '../../styles/worklog.css'

const preferences = 'tickroom.worklog.sources.v1'
function settings() {
  try {
    const stored = JSON.parse(localStorage.getItem(preferences) || 'null')
    const sources = agentNames.filter((name) => stored?.sources?.includes(name))
    if (sources.length) return { sources, auto: stored.auto === true }
  } catch {
    /* preferences are optional */
  }
  return { sources: agentNames, auto: false }
}
export function WorkCapture({
  incoming,
  target,
}: {
  incoming?: WorkBatch
  target?: string
}) {
  const [day] = useState(() => dateKey())
  const [initial] = useState(settings)
  const [sources, setSources] = useState(initial.sources)
  const [term, search] = useState('')
  const [fresh, onlyFresh] = useState(false)
  const [filter, bySource] = useState('')
  const [onlySelected, restrict] = useState(false)
  const [expanded, expand] = useState(new Set<string>())
  const [auto, automatic] = useState(initial.auto)
  const [scanning, busy] = useState(false)
  const [result, show] = useState<ScanResult>()
  const [selected, choose] = useState(new Set<string>())
  const [batch, review] = useState<WorkBatch | undefined>(incoming)
  const [usage, loadUsage] = useState<UsageView>()
  const [timeRefs, setTimeRefs] = useState<string[]>([])
  const [draftApp, chooseApp] = useState('')
  const [extra, setExtra] = useState('')
  const [issue, problem] = useState('')
  const [dirty, edited] = useState(false)
  const model = useConnection()
  const request = useRequest()
  const started = useRef(false)
  const preview = useWorkspace((s) => !!s.preview)
  const connected = model.ready && model.config?.provider === 'deepseek'
  const workspace = useWorkspace((s) => s.data)
  const known = workReceipts(workspace, day)
  const clips = result?.clips || []
  const clues = usageClues(
    usage?.days.find((d) => d.day === day),
    clips,
  )
  const sharedApps = clues.filter((c) => timeRefs.includes(c.app))
  const suggestions = useMemo(
    () => missedWork(clips, target ? new Map() : workReceipts(workspace, day)),
    [result?.clips, target, workspace, day],
  )
  const clue = clues.find((c) => c.app === draftApp)
  useEffect(() => {
    if (!desktop?.usage || incoming || preview) return
    let live = true
    void desktop
      .usage()
      .then(unwrap)
      .then((data) => {
        if (live) loadUsage(data)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [incoming, preview, result?.day])
  const already = clips.filter((c) => known.has(c.ref)).length
  const picked = clips.filter((clip) => selected.has(clip.ref))
  const visible = clips.filter(
    (c) =>
      (!filter || c.source === filter) &&
      (!fresh || !known.has(c.ref)) &&
      (!onlySelected || selected.has(c.ref)) &&
      (!term.trim() ||
        (c.request + ' ' + c.reply)
          .toLowerCase()
          .includes(term.trim().toLowerCase())),
  )
  const shown = new Set(visible.map((c) => c.ref))
  const hiddenCount = picked.filter((c) => !shown.has(c.ref)).length
  function showPicked() {
    search('')
    bySource('')
    onlyFresh(false)
    restrict(true)
    problem('')
  }
  const locked = scanning || request.busy
  const reset = () => {
    setTimeRefs([])
    show(undefined)
    search('')
    bySource('')
    onlyFresh(false)
    restrict(false)
    expand(new Set())
    choose(new Set())
    request.cancel()
    problem('')
    edited(false)
  }
  async function scan() {
    if (!desktop || !sources.length || preview || incoming || locked) return
    if (dirty && !confirm('重新读取会清空已编辑的摘录，继续吗？')) return
    reset()
    busy(true)
    try {
      const response = unwrap(await desktop.scanWork({ day, sources }))
      show(response)
      try {
        localStorage.setItem(preferences, JSON.stringify({ sources, auto }))
      } catch {
        /* optional */
      }
    } catch (e) {
      problem(e instanceof Error ? e.message : '读取失败，请重试。')
    } finally {
      busy(false)
    }
  }
  useEffect(() => {
    if (!started.current && initial.auto && desktop && !incoming && !preview) {
      started.current = true
      void scan()
    }
  }, [])
  function change(clip: WorkClip, patch: Partial<WorkClip>) {
    if (!result) return
    problem('')
    edited(true)
    show({
      ...result,
      clips: clips.map((c) => (c === clip ? { ...clip, ...patch } : c)),
    })
  }
  function group(ai: boolean) {
    if (!result || locked || !picked.length) return
    if (hiddenCount) {
      showPicked()
      problem('已展开全部勾选片段，请核对后再次点击。')
      return
    }
    const masked = clips.map((c) => ({
      ...c,
      request: redactWork(c.request),
      reply: redactWork(c.reply),
    }))
    if (
      masked.some(
        (c, i) =>
          selected.has(c.ref) &&
          (c.request !== clips[i].request || c.reply !== clips[i].reply),
      )
    ) {
      show({ ...result, clips: masked })
      problem('已重新处理编辑后的敏感信息或换行。请核对后再点一次。')
      return
    }
    if (picked.some((c) => !c.request.trim()))
      return problem('请求不能为空，请补充或取消勾选。')
    problem('')
    if (!ai) {
      review({ day, items: picked.map(localProposal) })
      return
    }
    if (!connected || !model.config) return problem('请先启用 DeepSeek。')
    const input = modelInput(picked, sharedApps)
    if (input.length > 28000)
      return problem('选中内容过长，请分批发送，每次最多约 2.8 万字。')
    void request.run(
      { ...model.config, jsonOutput: true },
      model.key,
      workInstruction,
      input,
      (text) => {
        try {
          const items = readProposals(text, picked)
          if (!items.length)
            return problem('未提取出工作事项，可以修改摘录或直接按条整理。')
          review({ day, items })
        } catch {
          problem('返回格式或来源编号不正确，没有写入。可重试或直接按条整理。')
        }
      },
    )
  }
  if (preview || (!incoming && !desktop))
    return <p>请在 Windows 本机工作区打开。</p>
  if (batch)
    return (
      <WorkReview
        key={batch.day}
        batch={batch}
        clips={clips.filter((c) =>
          batch.items.some((i) => i.refs.includes(c.ref)),
        )}
        target={target}
        back={incoming ? undefined : () => review(undefined)}
      />
    )
  return (
    <div className="workCapture">
      <form
        hidden
        data-unsaved={dirty || request.busy || !!extra.trim()}
        onSubmit={(e) => e.preventDefault()}
      />
      <header className="workIntro">
        <div>
          <span>{day} · 本机</span>
          <h3>{result ? '核对今天的工作片段' : '从今天的对话开始'}</h3>
        </div>
        <ol>
          <li className="current">1 选取片段</li>
          <li>2 确认任务</li>
        </ol>
      </header>
      {!!clues.length && (
        <details className="usageClues">
          <summary>
            今日软件用时 · {clues.length} 个应用
            {result
              ? '　' +
                clues.filter((c) => !c.represented).length +
                ' 个未匹配会话'
              : ''}
            {sharedApps.length
              ? ' · 已选 ' + sharedApps.length + ' 个给模型'
              : ''}
          </summary>
          <small>
            显示累计至少 5 分钟的应用。用时仅帮你回想，不能证明做过什么。
            {result && clips.length
              ? '勾选后，点击「发送给 DeepSeek」会附带所选应用名和当天总分钟数。'
              : ''}
          </small>
          <div className="usageList">
            {clues.map((c) => (
              <div key={c.app}>
                <label>
                  {result && !!clips.length && (
                    <input
                      type="checkbox"
                      aria-label={'给 DeepSeek 附带 ' + c.label + ' 用时'}
                      disabled={locked}
                      checked={timeRefs.includes(c.app)}
                      onChange={(e) =>
                        setTimeRefs(
                          e.target.checked
                            ? [...timeRefs, c.app]
                            : timeRefs.filter((a) => a !== c.app),
                        )
                      }
                    />
                  )}
                  <b>{c.label}</b>
                </label>
                <span>{usageTime(c.seconds)}</span>
                {result && <small>{c.represented ? '有会话' : '无会话'}</small>}
                <button
                  type="button"
                  disabled={locked}
                  className="link blue"
                  onClick={() => chooseApp(c.app)}
                >
                  补记
                </button>
              </div>
            ))}
          </div>
          {clue && (
            <form
              className="appRecollection"
              onSubmit={(e) => {
                e.preventDefault()
                const title = extra.trim()
                if (!title) return
                review({
                  day,
                  items: [
                    { title, summary: title, refs: [newRef()], mark: 'doing' },
                  ],
                })
              }}
            >
              <small>
                {clue.label} · {usageTime(clue.seconds)}
                　只把下面填写的内容放入候选，实际用时另填。
              </small>
              <input
                aria-label="补充工作的内容"
                value={extra}
                disabled={locked}
                onChange={(e) => setExtra(e.target.value)}
                maxLength={100}
                required
                placeholder="回想一下，当时在做什么？"
              />
              <button className="primary" disabled={locked || !extra.trim()}>
                加入补记候选
              </button>
              <button
                type="button"
                onClick={() => {
                  chooseApp('')
                  setExtra('')
                }}
              >
                取消
              </button>
            </form>
          )}
        </details>
      )}
      {!result ? (
        <div className="workSetup">
          <p>
            选择要读取的工具，只在本机提取今天的请求和文字答复。不会修改原始会话。
          </p>
          <div className="agentChoices">
            {agentNames.map((name, index) => (
              <label key={name} className={'agent-' + name}>
                <input
                  type="checkbox"
                  checked={sources.includes(name)}
                  disabled={scanning}
                  onChange={(e) =>
                    setSources(
                      e.target.checked
                        ? [...sources, name]
                        : sources.filter((n) => n !== name),
                    )
                  }
                />
                <b>{agents[name]}</b>
                <small>
                  {
                    [
                      '.codex / sessions',
                      '.workbuddy / projects',
                      '.dsh / sessions',
                    ][index]
                  }
                </small>
              </label>
            ))}
          </div>
          <label className="journalCheck">
            <input
              type="checkbox"
              disabled={scanning}
              checked={auto}
              onChange={(e) => automatic(e.target.checked)}
            />
            下次打开工作记录时，自动读取所选来源
          </label>
          <div className="workPrivacy">
            <Icon name="list" />
            <p>
              仅查找本地会话文件，跳过浏览器、工具调用和推理过程。点「发送给
              DeepSeek」才会向外发送勾选的摘录。原始会话不会写入刻间。
            </p>
          </div>
          <small>
            GPT 读取 Codex 会话。网页版 ChatGPT 的聊天不会出现在这里。
          </small>
          {issue && <p role="alert">{issue}</p>}
          <div className="workActions">
            <span>{sources.length} 个来源</span>
            <button
              type="button"
              className="primary"
              disabled={scanning || !sources.length}
              onClick={scan}
            >
              {scanning ? '本机读取中…' : '读取今日记录'}
              <Icon name="arrow" />
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="workStats">
            <button
              type="button"
              className="agentFilter"
              aria-pressed={!filter}
              onClick={() => bySource('')}
            >
              全部
            </button>
            {result.reports.map((r) => (
              <button
                type="button"
                key={r.source}
                className={'agentFilter agent-' + r.source}
                disabled={!r.count}
                aria-pressed={filter === r.source}
                onClick={() => bySource(filter === r.source ? '' : r.source)}
              >
                {agents[r.source]} ·{' '}
                {r.state === 'missing'
                  ? '未找到目录'
                  : r.state === 'unreadable'
                    ? '无法访问'
                    : String(r.count) + ' 条'}
                {r.limited ? '（已截取）' : ''}
                {r.skipped ? ' · 跳过 ' + r.skipped + ' 个文件' : ''}
              </button>
            ))}
            <button
              type="button"
              className="link"
              disabled={locked}
              onClick={() => {
                if (!dirty || confirm('返回会清空已编辑的摘录，继续吗？'))
                  reset()
              }}
            >
              更换来源
            </button>
          </div>
          {!!suggestions.length && (
            <div className="workSuggestions">
              <div>
                <b>发现 {suggestions.length} 条可能漏记的工作</b>
                <small>
                  从本次全部有答复的片段生成，合并重复请求。
                  {target ? '个人云接收时会检查重复项。' : '已排除本机记录。'}
                  仅在本机整理。
                </small>
              </div>
              <button
                disabled={locked}
                onClick={() => review({ day, items: suggestions })}
              >
                查看补记候选
              </button>
            </div>
          )}
          {!clips.length ? (
            <p className="workNoData">
              本机今天没有可整理的片段。请确认这些工具在本机保存过今天的会话，然后重新读取。
            </p>
          ) : (
            <>
              <p className="workNotice">
                接收方为 DeepSeek API。仅发送勾选的 {picked.length} 段请求和答复
                {sharedApps.length
                  ? '，另含已勾选的 ' +
                    sharedApps.length +
                    ' 个应用名和每日用时'
                  : ''}
                ，可能产生费用。按条整理只在本机进行。已尝试隐藏密钥、链接和路径，请自行核对客户名、项目名等敏感内容。可直接编辑或清空答复。
              </p>
              {result.reports.some((r) => r.limited) && (
                <small>
                  部分文件较大或记录较多，当前展示最近匹配的片段。可按来源分开读取。
                </small>
              )}
              {!connected && (
                <div className="workConnect">
                  <b>用 DeepSeek 归纳工作</b>
                  <small>
                    个人云保存的密钥不会复制到本机。在这里选择 DeepSeek
                    并启用即可。
                  </small>
                  <InlineModel />
                </div>
              )}
              {already > 0 && (
                <label className="journalCheck">
                  <input
                    type="checkbox"
                    checked={fresh}
                    onChange={(e) => onlyFresh(e.target.checked)}
                  />
                  隐藏本机已记录的 {already} 条片段
                </label>
              )}
              <div className="clipHeader">
                <input
                  aria-label="搜索工作片段"
                  type="search"
                  placeholder="搜请求或答复"
                  value={term}
                  onChange={(e) => search(e.target.value)}
                />
                <button
                  type="button"
                  aria-pressed={onlySelected}
                  className="clipOnly"
                  onClick={() =>
                    onlySelected ? restrict(false) : showPicked()
                  }
                >
                  只看已选 {selected.size}
                </button>
                <label className="journalCheck">
                  <input
                    type="checkbox"
                    checked={
                      !!visible.length &&
                      visible.every((c) => selected.has(c.ref))
                    }
                    disabled={locked || !visible.length}
                    onChange={(e) => {
                      const next = new Set(selected)
                      for (const c of visible)
                        if (e.target.checked) next.add(c.ref)
                        else next.delete(c.ref)
                      choose(next)
                    }}
                  />
                  全选当前 {visible.length} 条
                </label>
                <button
                  type="button"
                  className="link"
                  disabled={locked}
                  onClick={scan}
                >
                  重新读取
                </button>
              </div>
              <div className="clipList">
                {!visible.length && (
                  <p className="workNoData">
                    没有匹配片段。
                    <button
                      type="button"
                      className="link"
                      onClick={() => {
                        search('')
                        bySource('')
                        onlyFresh(false)
                        restrict(false)
                      }}
                    >
                      显示全部
                    </button>
                  </p>
                )}
                {clips.map((clip, i) => {
                  if (!shown.has(clip.ref)) return null
                  const chosen = selected.has(clip.ref)
                  const compact =
                    clips.length > 4 && !chosen && !expanded.has(clip.ref)
                  return (
                    <section
                      className={
                        (compact ? 'compactClip ' : '') +
                        'workClip' +
                        (chosen ? ' picked' : '')
                      }
                      key={clip.ref}
                    >
                      <label className="journalCheck">
                        <input
                          type="checkbox"
                          disabled={locked}
                          checked={chosen}
                          onChange={(e) => {
                            const next = new Set(selected)
                            if (e.target.checked) next.add(clip.ref)
                            else next.delete(clip.ref)
                            choose(next)
                          }}
                        />
                        <b>{agents[clip.source]}</b>
                        <time>{clip.time}</time>
                        <span>
                          {known.has(clip.ref)
                            ? '已记录'
                            : clip.reply
                              ? '有答复'
                              : '仅请求'}
                        </span>
                      </label>
                      {compact ? (
                        <button
                          className="clipExpand"
                          type="button"
                          onClick={() =>
                            expand(new Set([...expanded, clip.ref]))
                          }
                        >
                          <span>{clip.request}</span>
                          <Icon name="chev" />
                        </button>
                      ) : (
                        <>
                          <textarea
                            aria-label={'请求 ' + (i + 1)}
                            rows={Math.max(
                              1,
                              Math.min(5, Math.ceil(clip.request.length / 38)),
                            )}
                            maxLength={600}
                            value={clip.request}
                            disabled={locked}
                            onChange={(e) =>
                              change(clip, { request: e.target.value })
                            }
                          />
                          {clip.reply || chosen ? (
                            <textarea
                              aria-label={'答复 ' + (i + 1)}
                              className="clipReply"
                              placeholder="没有答复，可补充实际进度"
                              rows={Math.max(
                                1,
                                Math.min(6, Math.ceil(clip.reply.length / 40)),
                              )}
                              maxLength={800}
                              value={clip.reply}
                              disabled={locked}
                              onChange={(e) =>
                                change(clip, { reply: e.target.value })
                              }
                            />
                          ) : null}
                        </>
                      )}
                    </section>
                  )
                })}
              </div>
            </>
          )}
          <footer className="workFooter">
            {hiddenCount > 0 && (
              <button
                type="button"
                className="link hiddenPicks"
                onClick={showPicked}
              >
                另有 {hiddenCount} 条勾选项被筛选隐藏，查看全部已选
              </button>
            )}
            {(issue || request.error) && (
              <p role="alert">{issue || request.error}</p>
            )}
            {!!sharedApps.length && (
              <small className="chosenApps">
                发送给 DeepSeek 时会附带{' '}
                {sharedApps
                  .map(
                    (c) => c.label + ' ' + Math.floor(c.seconds / 60) + ' 分钟',
                  )
                  .join('、')}
                <button
                  type="button"
                  className="link"
                  disabled={locked}
                  onClick={() => setTimeRefs([])}
                >
                  取消附带
                </button>
              </small>
            )}
            <div className="workActions">
              <span>
                已选 {selected.size} 条
                {sharedApps.length
                  ? ' ＋ ' + sharedApps.length + ' 个应用用时'
                  : ''}
                {connected ? ' · ' + model.label : ''}
              </span>
              {!clips.length ? (
                <button type="button" onClick={scan}>
                  重新读取
                </button>
              ) : request.busy ? (
                <button type="button" onClick={request.cancel}>
                  取消归纳
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={!selected.size}
                    onClick={() => group(false)}
                  >
                    按条整理
                  </button>
                  <button
                    type="button"
                    disabled={!selected.size || !connected}
                    className="primary"
                    onClick={() => group(true)}
                  >
                    <Icon name="spark" />
                    发送给 DeepSeek
                  </button>
                </>
              )}
            </div>
          </footer>
        </>
      )}
    </div>
  )
}
