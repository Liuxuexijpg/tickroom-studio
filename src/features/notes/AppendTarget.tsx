import { useEffect, useState } from 'react'
import { Icon } from '../../components/Icon'
import {
  appendContent,
  type AppendPreview,
  type NoteList,
  type NoteResult,
} from '../../domain/insightArchive'
import type { Insight } from '../../domain/model'
import { unwrap } from '../../domain/desktop'
import { api, flush, useCloud } from '../../store/cloud'
import { desktop, useStorage, useWorkspace } from '../../store/workspace'
import { receiveNotes } from '../../store/vault'
import { VaultTree } from '../study/VaultTree'

export async function appendSaved(item: Insight, preview: AppendPreview) {
  const identity = useCloud.getState().identity
  const request = item.obsidian!.request
  const input = {
    id: item.id,
    request,
    version: preview.version,
    file: preview.file,
  }
  let result: NoteResult
  try {
    if (desktop) {
      if (useStorage.getState().unsaved) return
      result = unwrap(await desktop.appendNote(input))
    } else {
      // A concurrent pull may already be in progress. Wait for this save to land.
      await flush()
      if (useCloud.getState().pending && useCloud.getState().phase === 'saving')
        await flush()
      const state = useCloud.getState()
      if (
        !identity ||
        state.identity !== identity ||
        state.account !== 1 ||
        state.pending ||
        state.phase !== 'ready'
      )
        throw Error('Not saved')
      result = await api<NoteResult>('obsidian/append', 'POST', input)
    }
  } catch {
    result = { status: 'unavailable' }
  }
  if (
    useCloud.getState().identity !== identity ||
    useWorkspace.getState().preview
  )
    return
  receiveNotes([{ id: item.id, request, result }], true)
}

type Props = {
  item: Insight
  value: AppendPreview | null
  onChange: (value: AppendPreview | null) => void
  cancel: () => void
}
export function AppendTarget({ item, value, onChange, cancel }: Props) {
  const [list, setList] = useState<NoteList>()
  const [error, problem] = useState('')
  const [file, pick] = useState(item.obsidian?.target || '')
  const [revision, retry] = useState(0)
  useEffect(() => {
    let active = true
    problem('')
    async function load() {
      if (file) {
        const preview = desktop
          ? unwrap(await desktop.previewAppend(file))
          : await api<AppendPreview>('obsidian/preview', 'POST', { file })
        if (active) onChange(preview)
      } else {
        const data = desktop
          ? {
              files: unwrap(await desktop.indexVault()).files,
              truncated: false,
            }
          : await api<NoteList>('obsidian/files')
        if (active) setList(data)
      }
    }
    void load().catch(() => {
      if (active)
        problem(
          file
            ? '无法预览。请检查文件是否可写、为 UTF-8 且不超过 1 MB。'
            : '暂时无法打开目录，请检查连接。',
        )
    })
    return () => {
      active = false
    }
  }, [file, revision, onChange])
  function change(target: string) {
    onChange(null)
    pick(target)
  }
  return (
    <section className="insightSync appendTarget" aria-label="追加到已有笔记">
      <div className="noteSwitch">
        <strong>
          <Icon name="folder" />
          追加到已有笔记
        </strong>
        <button className="link" type="button" onClick={cancel}>
          取消追加
        </button>
      </div>
      {file ? (
        <>
          <div className="appendPath">
            <b>{file}</b>
            <button className="link" type="button" onClick={() => change('')}>
              更换笔记
            </button>
          </div>
          {value ? (
            <>
              <div className="appendPreview">
                <small>原笔记末尾 · 只读</small>
                <pre>{value.tail || '空笔记'}</pre>
                <small>本次将追加</small>
                <pre>{appendContent(item)}</pre>
              </div>
              <small>
                只追加预览内容和隐藏的防重复标记。原文保留，本条不另建文件，以后编辑不会自动追加。
              </small>
            </>
          ) : (
            !error && <small>正在检查笔记…</small>
          )}
        </>
      ) : (
        <div className="vaultFiles">
          <VaultTree
            files={list?.files || []}
            truncated={list?.truncated}
            searchLabel="搜索要追加的笔记"
            select={change}
            message={!list ? error || '正在读取目录…' : ''}
          />
        </div>
      )}
      {error && (
        <div role="alert">
          {file && error}{' '}
          <button
            className="link"
            type="button"
            onClick={() => retry(revision + 1)}
          >
            重试
          </button>
        </div>
      )}
    </section>
  )
}
