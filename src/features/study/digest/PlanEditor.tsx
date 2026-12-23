import { useState, type FormEvent } from 'react'
import { Icon } from '../../../components/Icon'
import {
  allDays,
  dayNames,
  defaultDigest,
  digestFolder,
  feeds,
  feedIds,
  labelDays,
  planInput,
  topicOptions,
  type DigestList,
  type DigestPlan,
  type PlanView,
} from '../../../domain/learningDigest'
import { DigestPreview } from './DigestPreview'
import { InlineModel } from '../../ai/ModelSettings'

function toggle<T>(list: T[], item: T) {
  return list.includes(item) ? list.filter((v) => v !== item) : [...list, item]
}
export function FeedIcon({ source }: { source: keyof typeof feeds }) {
  return (
    <i className={'feedIcon f-' + source}>
      <Icon
        name={
          source === 'github'
            ? 'layers'
            : source === 'arxiv'
              ? 'book'
              : source === 'huggingface'
                ? 'grid'
                : source === 'openai'
                  ? 'spark'
                  : 'target'
        }
      />
    </i>
  )
}
export function PlanEditor({
  book,
  plan,
  saving,
  onSave,
  close,
  onRefresh,
  error,
}: {
  book: DigestList
  plan?: PlanView
  saving: boolean
  onSave: (config: DigestPlan, run: boolean) => void
  close: () => void
  onRefresh: () => void
  error: string
}) {
  const [v, edit] = useState<DigestPlan>(() => {
    if (plan) return plan.config
    const value = defaultDigest()
    if (book.plans.some((p) => p.config.name === value.name)) value.name = ''
    value.summarize = !!book.model
    value.archive = book.canArchive
    return value
  })
  const [word, setWord] = useState('')
  const [issue, warn] = useState('')
  function change(p: Partial<DigestPlan>) {
    edit((x) => ({ ...x, ...p }))
    warn('')
  }
  function words() {
    return [
      ...new Set([
        ...v.topics,
        ...word
          .trim()
          .split(/[，,、\n]/)
          .map((x) => x.trim())
          .filter(Boolean),
      ]),
    ]
  }
  function addTopic() {
    const next = words()
    if (next.length > 10 || next.some((t) => t.length > 32))
      return warn('最多选 10 个关键词，每个不超过 32 字。')
    change({ topics: next })
    setWord('')
  }
  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (saving) return
    const submit = (e.nativeEvent as SubmitEvent).submitter
    const run = submit?.getAttribute('value') === 'run'
    const parsed = planInput.safeParse({
      ...v,
      name: v.name.trim(),
      days: [...v.days].sort(),
      sources: feedIds.filter((id) => v.sources.includes(id)),
      topics: words(),
    })
    if (!parsed.success) {
      const field = parsed.error.issues[0].path[0]
      warn(
        field === 'name'
          ? '请使用中文、字母、数字、空格、括号、短横线或加号命名。'
          : field === 'days'
            ? '请至少选择一个运行日。'
            : field === 'sources'
              ? '请至少选择一个来源。'
              : field === 'topics'
                ? '最多选 10 个关键词，每个不超过 32 字。'
                : '请检查时间和订阅内容。',
      )
      return
    }
    if (v.summarize && !book.model)
      return warn('先保存个人云 DeepSeek 连接并刷新，或取消勾选中文归纳。')
    onSave(parsed.data, run)
  }
  const today =
    plan && book.runs.find((r) => r.day === book.today && r.planId === plan.id)
  const canRun = !today
  const selection = {
    id: plan?.id,
    sources: feedIds.filter((id) => v.sources.includes(id)),
    topics: words(),
    perFeed: v.perFeed,
    window: v.window,
    mirror: v.mirror,
  }
  const zone = book.zone === 'Asia/Shanghai' ? '北京时间' : book.zone
  return (
    <form className="digestForm surface" onSubmit={save}>
      <header>
        <div>
          <small>学习日报 / 订阅设置</small>
          <h2>{plan ? '编辑订阅' : '新建订阅'}</h2>
        </div>
        <button
          type="button"
          aria-label="关闭订阅设置"
          disabled={saving}
          onClick={close}
        >
          <Icon name="close" />
        </button>
      </header>
      <fieldset className="digestFormGrid" disabled={saving}>
        <div className="dfCol">
          <div className="dfBlock">
            <div className="dfTitle">
              <h3>订阅名称</h3>
              <small>同时用作笔记名</small>
            </div>
            <input
              aria-label="订阅名称"
              placeholder="例如 多模态技术早报"
              required
              maxLength={36}
              value={v.name}
              onChange={(e) => change({ name: e.target.value })}
            />
          </div>
          <div className="dfBlock">
            <div className="dfTitle">
              <h3>信息来源</h3>
              <small>
                已选 {v.sources.length} / {feedIds.length}
              </small>
            </div>
            <div className="feedPicker">
              {feedIds.map((id) => (
                <label
                  key={id}
                  className={v.sources.includes(id) ? 'checked' : ''}
                >
                  <FeedIcon source={id} />
                  <span>
                    <b>{feeds[id].label}</b>
                    <small>{feeds[id].detail}</small>
                  </span>
                  <input
                    type="checkbox"
                    aria-label={feeds[id].label}
                    checked={v.sources.includes(id)}
                    onChange={() => change({ sources: toggle(v.sources, id) })}
                  />
                </label>
              ))}
            </div>
            {v.sources.includes('huggingface') && (
              <label className="dfCheck hintCheck">
                <input
                  type="checkbox"
                  checked={v.mirror}
                  onChange={(e) => change({ mirror: e.target.checked })}
                />
                <span>
                  官方不可用时允许读取 hf-mirror.com 的公开榜单
                  <small>镜像结果会标注，原文仍链接到 Hugging Face。</small>
                </span>
              </label>
            )}
            <div className="dfCounts">
              <label>
                资料时间范围
                <select
                  value={v.window}
                  onChange={(e) =>
                    change({
                      window: Number(e.target.value) as DigestPlan['window'],
                    })
                  }
                >
                  {[7, 14, 30].map((n) => (
                    <option key={n} value={n}>
                      近 {n} 天
                    </option>
                  ))}
                </select>
              </label>
              <label>
                每个来源最多
                <select
                  value={v.perFeed}
                  onChange={(e) => change({ perFeed: Number(e.target.value) })}
                >
                  {[1, 2, 3, 4].map((n) => (
                    <option key={n} value={n}>
                      {n} 条
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>
        </div>
        <div className="dfCol">
          <div className="dfBlock">
            <div className="dfTitle">
              <h3>定时生成</h3>
              <button
                type="button"
                className="digestToggle"
                aria-pressed={v.enabled}
                onClick={() => change({ enabled: !v.enabled })}
                aria-label="定时生成"
              >
                <i />
                {v.enabled ? '已开启' : '已关闭'}
              </button>
            </div>
            <div className="dfSchedule">
              <div className="dfTime">
                <input
                  aria-label="生成时间"
                  type="time"
                  value={v.time}
                  required
                  onChange={(e) => change({ time: e.target.value })}
                />
                <small>{zone}</small>
                <div>
                  <button
                    type="button"
                    aria-pressed={v.days.length === 7}
                    onClick={() => change({ days: [...allDays] })}
                  >
                    每天
                  </button>
                  <button
                    type="button"
                    aria-pressed={
                      v.days.length === 5 && v.days.every((x) => x <= 5)
                    }
                    onClick={() => change({ days: [1, 2, 3, 4, 5] })}
                  >
                    工作日
                  </button>
                </div>
              </div>
              <div className="dfDays">
                {dayNames.map((name, i) => (
                  <button
                    type="button"
                    key={name}
                    aria-pressed={v.days.includes(i + 1)}
                    onClick={() => change({ days: toggle(v.days, i + 1) })}
                  >
                    {name}
                  </button>
                ))}
              </div>
              <small>
                {v.enabled
                  ? (labelDays(v.days) || '请选择日期') +
                    ' ' +
                    v.time +
                    ' 由服务器运行，电脑关机也能生成。'
                  : '当前仅手动生成。开启定时后，从下一个选定时段开始。'}
              </small>
            </div>
          </div>
          <div className="dfBlock">
            <div className="dfTitle">
              <h3>优先关注</h3>
              <small>可留空 · 最多 10 个</small>
            </div>
            <div className="dfChips">
              {[...new Set([...topicOptions, ...v.topics])].map((t) => (
                <button
                  key={t}
                  type="button"
                  aria-pressed={v.topics.includes(t)}
                  disabled={!v.topics.includes(t) && v.topics.length >= 10}
                  onClick={() => change({ topics: toggle(v.topics, t) })}
                >
                  {t}
                </button>
              ))}
            </div>
            <div className="dfKeyword">
              <input
                aria-label="自定义关键词"
                placeholder="也可以输入 Qwen、Rust 等"
                value={word}
                maxLength={320}
                onChange={(e) => setWord(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    e.preventDefault()
                    addTopic()
                  }
                }}
              />
              <button type="button" onClick={addTopic} disabled={!word.trim()}>
                添加
              </button>
            </div>
            <small>
              在收集到的公开资料中优先选取匹配项，同一订阅近 7 天的链接会跳过。
            </small>
            <DigestPreview
              key={JSON.stringify(selection)}
              selection={selection}
            />
          </div>
          <div className="dfBlock">
            <h3>归纳和保存</h3>
            <label className="dfCheck">
              <input
                aria-label="DeepSeek 中文归纳"
                checked={v.summarize}
                type="checkbox"
                onChange={(e) => change({ summarize: e.target.checked })}
              />
              <span>
                用 DeepSeek 生成中文摘要和练习
                <small>
                  {book.model || '尚未连接'} ·
                  每期至多调用一次，使用个人云密钥，可能计费。仅发送公开条目，不发送个人笔记、任务和订阅偏好。
                </small>
              </span>
            </label>
            {v.summarize && !book.model && (
              <div className="dfInline">
                <InlineModel />
                <button className="link" type="button" onClick={onRefresh}>
                  刷新连接状态
                </button>
              </div>
            )}
            <label className="dfCheck">
              <input
                aria-label="自动存入 Obsidian"
                checked={v.archive}
                type="checkbox"
                onChange={(e) => change({ archive: e.target.checked })}
              />
              <span>
                自动存入 Obsidian
                <small>
                  {digestFolder} / 日期 · {v.name || '订阅名称'}.md
                </small>
                {v.archive && !book.canArchive && (
                  <small className="amber">
                    归档目录未就绪。先存个人云，恢复后可补写。
                  </small>
                )}
              </span>
            </label>
          </div>
        </div>
      </fieldset>
      <footer>
        {(issue || error) && <p role="alert">{issue || error}</p>}
        <div>
          <small>
            每期最多 {v.perFeed * v.sources.length} 条 ·{' '}
            {v.enabled ? '定时生成' : '仅手动生成'}
            {today ? ' · 今天已有运行记录' : ''}
          </small>
          <div className="dfActions">
            <button type="button" onClick={close} disabled={saving}>
              取消
            </button>
            <button
              type="submit"
              value="save"
              className={!canRun ? 'primary' : ''}
              disabled={saving}
            >
              {saving ? '保存中…' : '保存订阅'}
            </button>
            {canRun && (
              <button
                type="submit"
                value="run"
                disabled={saving}
                className="primary"
              >
                <Icon name="play" />
                保存并生成
              </button>
            )}
          </div>
        </div>
      </footer>
    </form>
  )
}
