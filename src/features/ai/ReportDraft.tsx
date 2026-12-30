import { InlineModel } from './ModelSettings'
import { same } from '../../domain/cloud'
import { cloud, useCloud } from '../../store/cloud'
import { useState, useLayoutEffect, useRef, type RefObject } from 'react'
import {
  confirmWrite,
  notify,
  ui,
  useUI,
  update,
  desktop,
  useStorage,
  useWorkspace,
} from '../../store/workspace'
import { unwrap } from '../../domain/desktop'
import { useConnection } from './connection'
import { useRequest } from './useRequest'

export function downloadReport(title: string, text: string) {
  const url = URL.createObjectURL(
    new Blob([text], { type: 'text/markdown;charset=utf-8' }),
  )
  const a = document.createElement('a')
  a.href = url
  a.download = title.replace(/[\\/:*?"<>|]/g, '-') + '.md'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}

import { ReportQuotes } from '../notes/NoteHistory'
export type ReportGuard = RefObject<((go: () => void) => void) | null>
export function ReportDraft({
  title,
  body,
  guard,
  draftId,
  project,
  history = false,
}: {
  title: string
  body: string
  guard: ReportGuard
  draftId: string
  project?: string
  history?: boolean
}) {
  const previous = useWorkspace((s) => s.data.reportDrafts?.[draftId])
  const [first] = useState(previous)
  const [draft, setDraft] = useState<string | null>(previous?.body ?? null)
  const [copyError, setCopyError] = useState('')
  const preview = useWorkspace((s) => !!s.preview)
  const storage = useStorage((s) => (preview ? undefined : s.info))
  const [saving, setSaving] = useState(false)
  const [leaving, setLeaving] = useState<{ go: () => void } | null>(null)
  const warning = useRef<HTMLDivElement>(null)
  const alive = useRef(false)
  const [savedText, setSavedText] = useState(previous?.body)
  const text = draft ?? body
  const dirty = draft !== null && draft !== (savedText ?? body)
  const connection = useConnection()
  const request = useRequest()
  const instruction =
    '请按原文的日期、受众和报告类型写一份简洁的中文 Markdown 报告。区分已完成、风险和下一步，保留项目名称、数据与验收结论。只依据提供的记录，不得虚构进度。直接输出正文。'
  useLayoutEffect(() => {
    alive.current = true
    guard.current = (go) => {
      if (saving) return
      if (!dirty) return go()
      setLeaving({ go })
      warning.current?.scrollIntoView({ block: 'nearest' })
    }
    if (leaving) warning.current?.focus()
    return () => {
      guard.current = null
      alive.current = false
    }
  }, [guard, dirty, saving, leaving])
  function close() {
    if (useUI.getState().dialog?.kind === 'report') ui({ dialog: null })
  }
  async function save(asDraft = false, go?: () => void) {
    if (saving || !text.trim()) return
    const existing = useWorkspace.getState().data
    if (
      !same(first, existing.reportDrafts?.[draftId]) &&
      existing.reportDrafts?.[draftId]?.body !== text
    ) {
      setCopyError(
        '另一处已修改这篇草稿。请先复制当前内容，再重新打开核对，不会覆盖新稿。',
      )
      return
    }
    setSaving(true)
    setCopyError('')
    request.cancel()
    const at = Date.now()
    let name = title
    try {
      update((w) => {
        const reportDrafts = { ...w.reportDrafts }
        if (asDraft) {
          reportDrafts[draftId] = { title, body: text, at }
          return { ...w, reportDrafts }
        }
        delete reportDrafts[draftId]
        let version = 1
        while (Object.hasOwn(w.reports, name) && w.reports[name] !== text)
          name = title + ' · 第 ' + ++version + ' 稿'
        return { ...w, reportDrafts, reports: { ...w.reports, [name]: text } }
      })
      await confirmWrite((w) =>
        asDraft
          ? w.reportDrafts?.[draftId]?.body === text
          : w.reports[name] === text && !w.reportDrafts?.[draftId],
      )
      if (!alive.current) return
      setSavedText(text)
      setLeaving(null)
      let message = asDraft
        ? '草稿已保留，可从复盘与档案继续'
        : '报告已存入档案'
      if (!asDraft && desktop && storage?.autoArchive) {
        try {
          unwrap(await desktop.exportReport(name))
          message = '已存入档案并写入 Markdown 副本'
        } catch (err) {
          setCopyError(
            '档案已保存，Markdown 副本写入失败。' +
              (err instanceof Error ? err.message : '请检查目录。') +
              ' 可在报告档案中重试。',
          )
          return
        }
      }
      if (!alive.current) return
      if (go) go()
      else if (!asDraft) close()
      notify(
        message +
          (preview
            ? ' · 仅示例'
            : cloud
              ? ' · 个人云已同步'
              : desktop
                ? ' · 已存至本机'
                : ' · 已存至当前浏览器'),
      )
    } catch (err) {
      // Roll back only this editor's speculative entry on a definite rejection.
      // If the reply was lost, preserve the original operation for an idempotent retry.
      if (!preview && cloud && useCloud.getState().phase === 'failed') {
        update((w) => {
          const reportDrafts = { ...w.reportDrafts }
          const reports = { ...w.reports }
          if (asDraft) {
            if (
              reportDrafts[draftId]?.at !== at ||
              reportDrafts[draftId]?.body !== text
            )
              return w
            delete reportDrafts[draftId]
          } else {
            if (reports[name] !== text || reportDrafts[draftId]) return w
            if (!Object.hasOwn(existing.reports, name)) delete reports[name]
          }
          const original = existing.reportDrafts?.[draftId]
          if (original) reportDrafts[draftId] = original
          return { ...w, reports, reportDrafts }
        })
      }
      setLeaving(null)
      setDraft(text)
      setCopyError(
        (err instanceof Error ? err.message : '未能确认保存。') +
          ' 可复制正文或下载 Markdown。',
      )
    } finally {
      setSaving(false)
    }
  }
  async function copy(prompt: boolean) {
    try {
      await navigator.clipboard.writeText(
        prompt ? instruction + '\n\n' + text : text,
      )
      notify('已复制')
    } catch {
      setCopyError('浏览器未允许剪贴板，请从正文中选中并复制。')
    }
  }
  return (
    <div className="reportFields" data-unsaved={dirty || saving}>
      {leaving && (
        <div ref={warning} tabIndex={-1} role="alert" className="draftGuard">
          <b>还有未保存的修改</b>
          <p>
            保存到
            {preview
              ? '当前示例'
              : cloud
                ? '当前个人云账号'
                : desktop
                  ? '本机工作区'
                  : '当前浏览器'}
            的报告草稿，下次可以继续写。
          </p>
          <div className="actions">
            <button
              type="button"
              disabled={saving}
              onClick={() => setLeaving(null)}
            >
              继续编辑
            </button>
            <button
              type="button"
              disabled={saving || !text.trim()}
              className="primary"
              onClick={() => void save(true, leaving.go)}
            >
              保留草稿并离开
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                setLeaving(null)
                leaving.go()
              }}
            >
              放弃本次修改
            </button>
          </div>
        </div>
      )}
      <div className="help" role="status">
        {saving
          ? cloud && !preview
            ? '等待个人云确认…'
            : '正在保存…'
          : dirty
            ? '有未保存修改'
            : previous
              ? '已恢复草稿 · ' + new Date(previous.at).toLocaleString()
              : history
                ? title
                : '根据工作区记录生成，可直接修改'}
      </div>
      {project && !saving && (
        <ReportQuotes
          project={project}
          insert={(value) => {
            request.cancel()
            setDraft(text.trimEnd() + '\n\n' + value + '\n')
          }}
        />
      )}
      <label>
        报告正文
        <textarea
          className="report aiReport"
          value={text}
          readOnly={saving}
          onChange={(e) => {
            request.cancel()
            setDraft(e.target.value)
          }}
        />
      </label>
      <div className="actions">
        {connection.ready && connection.config ? (
          <button
            disabled={request.busy || saving || !text.trim()}
            onClick={() => {
              if (connection.config)
                void request.run(
                  connection.config,
                  connection.key,
                  instruction,
                  text,
                  setDraft,
                )
            }}
          >
            {request.busy ? '正在生成…' : '用 AI 生成报告'}
          </button>
        ) : (
          <InlineModel />
        )}
        {request.busy && <button onClick={request.cancel}>取消生成</button>}
        {draft !== null && !history && (
          <button
            onClick={() => {
              if (dirty && !confirm('放弃当前编辑，重新读取最新模板？')) return
              request.cancel()
              setDraft(body)
            }}
          >
            恢复本地模板
          </button>
        )}
      </div>
      <p className="help">
        {connection.ready
          ? '点击生成时，仅将上方正文发送至 ' +
            connection.label +
            '（' +
            connection.config?.baseUrl +
            '）。'
          : '可直接编辑本地模板，也可配置模型后生成。'}
      </p>
      {(request.error || copyError) && (
        <p role="alert" className="red">
          {request.error || copyError}
        </p>
      )}
      <p className="help">
        保留的草稿仅在当前工作区可见，不写入外部笔记。存入档案后可在「复盘与档案
        → 报告档案」查看，数据保存在
        {preview
          ? '临时示例，退出后丢弃'
          : cloud
            ? '个人云工作区'
            : desktop
              ? '本机 SQLite 数据库'
              : '当前浏览器'}
        。
        {storage?.autoArchive && (
          <span className="archiveTarget">
            同时另存到 {storage.vaultRoot} / {storage.reportFolder}
          </span>
        )}
      </p>
      <div className="actions">
        <button
          disabled={!text.trim()}
          onClick={() => downloadReport(title, text)}
        >
          下载 .md
        </button>
        <button disabled={!text.trim()} onClick={() => copy(true)}>
          复制提示词
        </button>
        <button disabled={!text.trim()} onClick={() => copy(false)}>
          复制 Markdown
        </button>
        <button
          type="button"
          disabled={saving || request.busy || !text.trim()}
          onClick={() => void save(true, close)}
        >
          保存草稿
        </button>
        <button
          className="primary"
          disabled={saving || request.busy || !text.trim()}
          onClick={() => void save()}
        >
          {saving ? '正在归档…' : '存入档案'}
        </button>
      </div>
    </div>
  )
}
