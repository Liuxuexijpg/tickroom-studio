import { useState } from 'react'
import { navigate, notify, ui, update } from '../../store/workspace'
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

export function ReportDraft({ title, body }: { title: string; body: string }) {
  const [draft, setDraft] = useState<string | null>(null)
  const [copyError, setCopyError] = useState('')
  const text = draft ?? body
  const connection = useConnection()
  const request = useRequest()
  const instruction =
    '请按原文的日期、受众和报告类型写一份简洁的中文 Markdown 报告。区分已完成、风险和下一步，保留项目名称、数据与验收结论。只依据提供的记录，不得虚构进度。直接输出正文。'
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
    <>
      <label>
        报告正文
        <textarea
          className="report aiReport"
          value={text}
          onChange={(e) => {
            request.cancel()
            setDraft(e.target.value)
          }}
        />
      </label>
      <div className="actions">
        {connection.ready && connection.config ? (
          <button
            disabled={request.busy || !text.trim()}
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
          <button onClick={() => navigate('settings')}>配置 AI 模型</button>
        )}
        {request.busy && <button onClick={request.cancel}>取消生成</button>}
        {draft !== null && (
          <button
            onClick={() => {
              request.cancel()
              setDraft(null)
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
        草稿关闭后不保留。存入档案后可在本浏览器的「复盘与档案 →
        报告档案」查看。也可下载 .md 文件放进 Obsidian 仓库。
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
          className="primary"
          disabled={request.busy || !text.trim()}
          onClick={() => {
            update((w) => {
              let name = title
              let version = 1
              while (Object.hasOwn(w.reports, name) && w.reports[name] !== text)
                name = title + ' · 第 ' + ++version + ' 稿'
              return { ...w, reports: { ...w.reports, [name]: text } }
            })
            ui({ dialog: null })
            notify('报告已存入档案')
          }}
        >
          存入档案
        </button>
      </div>
    </>
  )
}
