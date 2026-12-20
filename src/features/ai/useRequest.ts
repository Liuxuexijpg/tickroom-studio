import { useCallback, useEffect, useRef, useState } from 'react'
import { cloud } from '../../store/cloud'
import { savedCloudChat } from './connection'
import { chat, type Connection } from './client'

export function useRequest() {
  const active = useRef<AbortController | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(
    () => () => {
      active.current?.abort()
      active.current = null
    },
    [],
  )
  const cancel = useCallback(() => {
    active.current?.abort()
    active.current = null
    setBusy(false)
    setError('')
  }, [])
  async function run(
    config: Connection,
    key: string,
    instruction: string,
    input: string,
    accept: (result: string) => void,
  ) {
    active.current?.abort()
    const controller = new AbortController()
    active.current = controller
    const timeout = setTimeout(() => controller.abort('timeout'), 120_000)
    setBusy(true)
    setError('')
    try {
      const result =
        config.saved && cloud
          ? await savedCloudChat(config, instruction, input, controller.signal)
          : await chat(config, key, instruction, input, controller.signal)
      if (active.current === controller && !controller.signal.aborted)
        accept(result)
    } catch (err) {
      if (active.current === controller)
        setError(
          controller.signal.reason === 'timeout'
            ? '模型响应超时，请重试或调整模型设置。'
            : err instanceof Error
              ? err.message
              : '模型请求失败，请重试。',
        )
    } finally {
      clearTimeout(timeout)
      if (active.current === controller) {
        active.current = null
        setBusy(false)
      }
    }
  }
  return { busy, error, run, cancel }
}
