import { useEffect, useState } from 'react'
import { api } from '../../../store/cloud'
import {
  feedName,
  feedResults,
  selectionInput,
  sourceIssue,
  type DigestSelection,
  type SelectionPreview,
} from '../../../domain/learningDigest'
import { Icon } from '../../../components/Icon'

export function DigestPreview({ selection }: { selection: DigestSelection }) {
  const [sample, setSample] = useState<SelectionPreview>()
  const [pending, setPending] = useState<AbortController>()
  const [issue, warn] = useState('')
  useEffect(() => () => pending?.abort(), [pending])
  async function load() {
    if (sample) {
      setSample(undefined)
      return
    }
    const parsed = selectionInput.safeParse(selection)
    if (!parsed.success)
      return warn(
        selection.sources.length
          ? '请检查关键词，最多 10 个，每个不超过 32 字。'
          : '请先选择信息来源。',
      )
    warn('')
    const stop = new AbortController()
    setPending(stop)
    try {
      const response = await api<SelectionPreview>(
        'digests/preview',
        'POST',
        parsed.data,
        AbortSignal.any([stop.signal, AbortSignal.timeout(40000)]),
      )
      if (!stop.signal.aborted) setSample(response)
    } catch {
      if (!stop.signal.aborted)
        warn('暂时无法读取选题，请检查个人云连接后重试。')
    } finally {
      if (!stop.signal.aborted) setPending(undefined)
    }
  }
  return (
    <section className="digestPreview">
      <div>
        <button
          type="button"
          aria-expanded={!!sample}
          disabled={!!pending}
          onClick={() => void load()}
        >
          <Icon name="book" />
          {pending ? '正在收集…' : sample ? '收起预览' : '预览选题'}
        </button>
        <small>
          {sample
            ? sample.day + ' · ' + sample.items.length + ' 条候选'
            : '只查公开来源，不调用模型，不保存订阅。'}
        </small>
      </div>
      {issue && <p role="alert">{issue}</p>}
      {sample && (
        <div className="previewSources">
          {sample.checks.map((check) => (
            <section key={check.source}>
              <h4>
                {feedName(check)}{' '}
                <small className={sourceIssue(check) ? 'amber' : ''}>
                  {check.count
                    ? check.count + ' / ' + check.found
                    : feedResults[check.result]}
                </small>
              </h4>
              {sample.items
                .filter((x) => x.source === check.source)
                .map((x) => (
                  <div key={x.url}>
                    <b>{x.title}</b>
                    <small>
                      {x.published} · {x.signal}
                    </small>
                  </div>
                ))}
            </section>
          ))}
          <small>
            按当前选项试选，正式生成时可能随榜单和日期更新。预览不会调用
            DeepSeek 或创建文件。
          </small>
        </div>
      )}
    </section>
  )
}
