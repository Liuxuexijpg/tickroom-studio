import { useState } from 'react'
import { navigate } from '../../store/workspace'
import { useConnection } from './connection'
import { useRequest } from './useRequest'

interface Props {
  label: string
  scope: string
  placeholder: string
  instruction: string
  context?: unknown
  accept: (result: string) => void
  initialText?: string
  initialOpen?: boolean
  reset?: () => void
}
export function Prompt({
  label,
  scope,
  placeholder,
  instruction,
  context,
  accept,
  initialText = '',
  initialOpen = false,
  reset,
}: Props) {
  const [open, setOpen] = useState(initialOpen)
  const [text, setText] = useState(initialText)
  const { config, key, ready, label: model } = useConnection()
  const request = useRequest()
  return (
    <div className="aiPrompt">
      <button
        type="button"
        className="link blue"
        aria-expanded={open}
        onClick={() => {
          request.cancel()
          setOpen(!open)
        }}
      >
        {label} {open ? '▴' : '▾'}
      </button>
      {open &&
        (ready && config ? (
          <>
            <label>
              指令
              <textarea
                value={text}
                maxLength={4000}
                placeholder={placeholder}
                onChange={(e) => {
                  request.cancel()
                  reset?.()
                  setText(e.target.value)
                }}
              />
            </label>
            <small>
              发送至 {model}（{config.baseUrl}） · {scope}
            </small>
            {context !== undefined && (
              <details className="aiContext">
                <summary>查看待发送上下文</summary>
                <pre>{JSON.stringify(context, null, 2)}</pre>
              </details>
            )}
            <div className="actions">
              <button
                type="button"
                disabled={!text.trim() || request.busy}
                onClick={() => {
                  reset?.()
                  void request.run(
                    config,
                    key,
                    instruction,
                    JSON.stringify({ instruction: text.trim(), context }),
                    accept,
                  )
                }}
              >
                {request.busy ? '生成中…' : '发送指令'}
              </button>
              {request.busy && (
                <button type="button" onClick={request.cancel}>
                  取消生成
                </button>
              )}
            </div>
            {request.error && (
              <p role="alert" className="red">
                {request.error}
              </p>
            )}
          </>
        ) : (
          <p>
            先配置模型连接，再使用此功能。{' '}
            <button type="button" onClick={() => navigate('settings')}>
              前往系统设置
            </button>
          </p>
        ))}
    </div>
  )
}
