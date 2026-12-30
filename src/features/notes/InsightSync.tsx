import { useEffect, useState } from 'react'
import { Icon } from '../../components/Icon'
import {
  noteMessages as labels,
  insightMarkdown,
  noteName,
  type NoteResult,
} from '../../domain/insightArchive'
import type { Insight } from '../../domain/model'
import { same } from '../../domain/cloud'
import { useCloud } from '../../store/cloud'
import { noteUrl } from '../../domain/obsidian'
import { useNoteFiles } from '../../store/vault'
import { ui, notify } from '../../store/workspace'
import { checkNote, useNoteAccess, useDeviceVault } from './useObsidian'

export function InsightBadge({ item }: { item: Insight }) {
  const access = useNoteAccess()
  const receipt = useNoteFiles((s) => s.receipts.get(item.id))
  if (!access || !item.obsidian) return null
  const result =
    receipt?.request === item.obsidian.request ? receipt.result : undefined
  const enabled = item.obsidian.enabled
  return (
    <button
      type="button"
      className={
        'noteBadge ' +
        ((enabled || item.obsidian.target) &&
        result &&
        !['saved', 'current', 'appended', 'duplicate'].includes(result.status)
          ? 'attentionNote'
          : '')
      }
      onClick={() => ui({ dialog: { kind: 'insight', id: item.id } })}
    >
      <Icon name="gem" />
      {item.obsidian.target
        ? (result ? labels[result.status] + ' · ' : '分类笔记 · ') +
          item.obsidian.target.split('/').at(-1)
        : !enabled
          ? '已关闭 Obsidian 同步'
          : result
            ? labels[result.status]
            : 'Obsidian · 查看同步'}
    </button>
  )
}
function download(item: Insight) {
  const url = URL.createObjectURL(
    new Blob([insightMarkdown(item)], { type: 'text/markdown;charset=utf-8' }),
  )
  const a = document.createElement('a')
  a.href = url
  a.download = noteName(item) + '.md'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
export function InsightSync({
  item,
  original,
  enabled,
  onToggle,
  onAdopt,
  merge,
  review,
}: {
  item: Insight
  original?: Insight
  enabled: boolean
  onToggle: (value: boolean) => void
  onAdopt: (text: string, version: string) => void
  merge?: string
  review?: boolean
}) {
  const connection = useNoteAccess()
  const vault = useDeviceVault()
  const [result, setResult] = useState<NoteResult>()
  const [busy, setBusy] = useState(false)
  const linked = !!(connection && enabled && original?.obsidian?.enabled)
  const [trigger, setTrigger] = useState(0)
  const waiting = useCloud((s) => s.pending)
  async function retry() {
    if (!original || waiting || busy || !same(original, item)) return
    setBusy(true)
    const latest = await checkNote(original, 'write')
    setResult(latest)
    setBusy(false)
    if (latest.status === 'reflection' || latest.status === 'conflict')
      setTrigger((v) => v + 1)
  }
  useEffect(() => {
    if (!linked || !original || review) return
    let ignore = false
    setBusy(true)
    void checkNote(original, 'inspect').then((value) => {
      if (!ignore) {
        setResult(value)
        setBusy(false)
      }
    })
    return () => {
      ignore = true
    }
  }, [linked, original, trigger, review])
  const href =
    result?.file && vault && result.status !== 'missing'
      ? noteUrl({ file: result.file, vault })
      : ''
  const external = result?.external
  const compare =
    linked && result && ['conflict', 'reflection'].includes(result.status)
  const writable =
    connection?.canWrite || !!(connection && original?.obsidian?.enabled)
  function adopt(append: boolean) {
    if (!result?.version || external === undefined) return
    const mine = item.reflection?.trim() || ''
    const text = append
      ? [mine, external].filter(Boolean).join('\n\n')
      : external
    if (text.length > 6000)
      return notify('合并后超过 6000 字，请手动整理两边的感悟。')
    onAdopt(text, result.version)
  }
  if (!writable && review) return null
  return (
    <section className="insightSync" aria-label="随手记归档">
      <div className="noteSwitch">
        {writable ? (
          <label>
            <input
              type="checkbox"
              name="syncInsight"
              checked={enabled}
              onChange={(e) => onToggle(e.target.checked)}
            />
            <Icon name="gem" />
            同步到 Obsidian
          </label>
        ) : (
          <small>可将这条随手记另存为 Markdown</small>
        )}
        {!review && (
          <button
            type="button"
            className="link"
            onClick={() => download(item)}
            disabled={!item.text.trim()}
          >
            下载 Markdown
          </button>
        )}
      </div>
      {writable && connection && (
        <small>
          {enabled ? (
            <>
              {vault && vault + ' / '}
              {result?.file || connection.folder}
              {!connection.available
                ? ' · 连接暂不可用，工作区保存后可重试。'
                : ' · 一条一篇，含原文、感悟和复习记录。图片及关联内容留在刻间。'}
            </>
          ) : (
            '仅保存到灵感库。已有的 Markdown 文件会保留。'
          )}
        </small>
      )}
      {enabled && writable && !review && (
        <small>
          刻间管理原文。可在 Obsidian
          的「我的感悟」下续写，请保留分隔标记。外部续写会留在笔记里，需要同步回刻间时点「带回感悟」。
        </small>
      )}
      {linked && !review && (
        <>
          <div className="noteStatus" aria-live="polite">
            <span>
              {busy ? '正在检查文件…' : result ? labels[result.status] : ''}
            </span>
            <button
              className="link"
              type="button"
              disabled={busy}
              onClick={() => setTrigger((v) => v + 1)}
            >
              重新检查
            </button>
            {href && (
              <a className="obsLink" href={href}>
                打开文件 <Icon name="external" />
              </a>
            )}
          </div>
          {result &&
            ['pending', 'missing', 'unavailable'].includes(result.status) &&
            (waiting || !same(original, item) ? (
              <small>保存随手记后会重试写入。</small>
            ) : (
              <button type="button" disabled={busy} onClick={retry}>
                重试写入 Obsidian
              </button>
            ))}
          {result?.status === 'edited' && (
            <small>
              文件已保留。可先下载当前版本，对照原文或恢复分隔标记后再试。
            </small>
          )}
          {compare && (
            <div className="noteCompare">
              <strong>Obsidian 里的感悟</strong>
              {external !== undefined ? (
                <>
                  <pre>{external || '（已清空）'}</pre>
                  {merge === result.version ? (
                    <small>
                      已放入上方感悟框，可继续修改。保存随手记后才会同步。
                    </small>
                  ) : (
                    <>
                      <div className="actions">
                        <button type="button" onClick={() => adopt(false)}>
                          带回感悟
                        </button>
                        {result.status === 'conflict' && (
                          <button
                            type="button"
                            onClick={() =>
                              onAdopt(item.reflection || '', result.version!)
                            }
                          >
                            用当前感悟
                          </button>
                        )}
                        {!!external &&
                          !!item.reflection?.trim() &&
                          !external.includes(item.reflection.trim()) && (
                            <button type="button" onClick={() => adopt(true)}>
                              保留两边
                            </button>
                          )}
                      </div>
                      <small>
                        选择后可在上方编辑。未选择时保留文件中的感悟。
                      </small>
                    </>
                  )}
                </>
              ) : (
                <small>
                  感悟超过 6000 字，请在 Obsidian 里整理。刻间会保留原文件。
                </small>
              )}
            </div>
          )}
        </>
      )}
    </section>
  )
}
