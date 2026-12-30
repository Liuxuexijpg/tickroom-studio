import { cloud, useCloud } from '../../store/cloud'
import {
  useWorkspace,
  update,
  confirmWrite,
  retrySave,
  useStorage,
} from '../../store/workspace'
import type { Workspace } from '../../domain/model'
import { merge } from '../../domain/cloud'
import { useState } from 'react'

export type Mutation = { data: Workspace; matches: (w: Workspace) => boolean }
type Receipt = Mutation & {
  before: Workspace
  owner?: string
  preview: boolean
}

// A retry after losing the reply must check the same operation, not create a second record.
export function useConfirmedAction() {
  const [sending, setSending] = useState(false)
  const [waiting, setWaiting] = useState<Receipt>()
  const [error, setError] = useState('')
  async function submit(
    create: (w: Workspace) => Mutation,
    completed: () => void,
  ) {
    if (sending) return
    setSending(true)
    setError('')
    let job = waiting
    try {
      const { data: before, preview } = useWorkspace.getState()
      const owner = useCloud.getState().identity
      if (!job) {
        if (cloud && !preview && useCloud.getState().phase !== 'ready')
          throw Error('请先等待个人云同步完成。')
        const op = create(before)
        update(() => op.data)
        job = {
          ...op,
          before,
          owner,
          preview: !!preview,
          data: useWorkspace.getState().data,
        }
        setWaiting(job)
      } else if (job.owner !== owner || job.preview !== !!preview)
        throw Error('工作区已切换，请回到原工作区核对。')
      else if (!cloud && useStorage.getState().unsaved) retrySave()
      await confirmWrite(job.matches)
      setWaiting(undefined)
      completed()
    } catch (e) {
      if (
        job &&
        !job.preview &&
        cloud &&
        useCloud.getState().identity === job.owner &&
        useCloud.getState().phase === 'failed' &&
        !useWorkspace.getState().preview
      ) {
        const current = useWorkspace.getState().data
        const reverted =
          current === job.data
            ? job.before
            : merge(job.data, job.before, current)
        if (reverted) {
          update(() => reverted)
          setWaiting(undefined)
        }
      }
      setError(e instanceof Error ? e.message : '尚未确认，请保留页面后重试。')
    } finally {
      setSending(false)
    }
  }
  return {
    submit,
    sending,
    waiting: !!waiting,
    error,
    busy: !!waiting || sending,
  }
}
