import { useState } from 'react'
import {
  recoverTrash,
  restoreRevision,
  saveRevision,
  trashNote,
  referringNotes,
} from '../../domain/knowledge'
import { notify, update, useWorkspace, ui } from '../../store/workspace'
import { useConfirmedAction } from '../worklog/commit'
const names = {
  manual: '手动保存',
  edit: '编辑前',
  check: '勾选前',
  recover: '恢复前',
  remove: '删除前',
}
const stamp = (at: number) =>
  new Date(at).toLocaleString('zh-CN', { hour12: false })
export function History({ name }: { name: string }) {
  const w = useWorkspace((s) => s.data)
  const list = w.knowledge?.[name]?.versions || []
  const [removing, ask] = useState(false)
  const [selected, select] = useState<{ body: string; expected: string }>()
  const body = w.notes[name]
  const job = useConfirmedAction()
  function snapshot() {
    try {
      update((w) => saveRevision(w, name))
      notify('已保存当前版本')
    } catch (e) {
      notify((e as Error).message)
    }
  }
  return (
    <details className="historyBox noteBlock">
      <summary>版本历史 · {list.length}</summary>
      <div className="noteTools">
        <button
          onClick={snapshot}
          disabled={job.busy || list.at(-1)?.body === body}
        >
          保存当前版本
        </button>
        <button className="link red" onClick={() => ask(!removing)}>
          移入回收站
        </button>
      </div>
      {removing && (
        <div className="noteWarning">
          <p>
            移除「{name}
            」及其在项目和课题中的入口？可在回收站恢复。任务和外部笔记保留。
          </p>
          <div className="noteTools">
            <button disabled={job.busy} onClick={() => ask(false)}>
              取消
            </button>
            <button
              className="red"
              disabled={job.sending}
              onClick={() =>
                void job.submit(
                  (w) => {
                    const data = trashNote(w, name, body)
                    return {
                      data,
                      matches: (s) =>
                        !Object.hasOwn(s.notes, name) &&
                        s.knowledge?.[name]?.deleted?.body === body,
                    }
                  },
                  () => notify('已移入回收站'),
                )
              }
            >
              确认移入
            </button>
          </div>
        </div>
      )}
      {body.length > 220000 && (
        <p role="status" className="noteWarning">
          正文超过 22 万字，暂不自动保留版本。请先导出 Markdown。
        </p>
      )}
      <small>
        自动保留编辑前的内容，每篇最近 20
        版，历史总量接近上限时移除最早的旧稿。恢复正文后，已关联的勾选以当前任务为准。
      </small>
      <div className="revisionList">
        {list
          .slice()
          .reverse()
          .map((v, i) => (
            <button
              key={v.at + '-' + i}
              onClick={() => select({ body: v.body, expected: body })}
              aria-pressed={selected?.body === v.body}
            >
              <b>{names[v.action]}</b> {stamp(v.at)} · {v.body.length} 字
            </button>
          ))}
      </div>
      {selected && (
        <>
          <pre>{selected.body || '（空白）'}</pre>
          <div className="noteTools">
            <button onClick={() => select(undefined)}>收起预览</button>
            <button
              className="primary"
              disabled={job.busy || selected.body === body}
              onClick={() => {
                try {
                  update((w) =>
                    restoreRevision(w, name, selected.body, selected.expected),
                  )
                  select(undefined)
                  notify('正文已恢复，之前的内容已留存')
                } catch (e) {
                  notify((e as Error).message)
                }
              }}
            >
              恢复此版本
            </button>
          </div>
        </>
      )}
      {job.error && (
        <p className="red" role="alert">
          {job.error}
        </p>
      )}
    </details>
  )
}

export function Trash() {
  const records = useWorkspace((s) => s.data.knowledge)
  const rows = Object.entries(records || {})
    .flatMap(([name, r]) => (r.deleted ? [{ name, ...r.deleted }] : []))
    .sort((a, b) => b.at - a.at)
  const [confirm, ask] = useState('')
  return (
    <details className="noteBin noteBlock">
      <summary>回收站 · {rows.length}</summary>
      {!rows.length && <p>这里还没有删除的笔记。</p>}
      {rows.map((row) => {
        function restore(purge = false) {
          try {
            update((w) => recoverTrash(w, row.name, row.at, purge))
            if (!purge) ui({ note: row.name })
            notify(purge ? '已清除这篇笔记及其历史' : '已恢复笔记')
            ask('')
          } catch (e) {
            notify((e as Error).message)
          }
        }
        return (
          <div key={row.name} className="trashedNote">
            <b>{row.name}</b>
            <small>{stamp(row.at)}</small>
            <details>
              <summary>预览</summary>
              <pre>{row.body}</pre>
            </details>
            {confirm === row.name ? (
              <>
                <p>永久删除正文和版本记录？当前工作区内不可撤销。</p>
                <div className="noteTools">
                  <button onClick={() => ask('')}>取消</button>
                  <button className="red" onClick={() => restore(true)}>
                    确认清除
                  </button>
                </div>
              </>
            ) : (
              <div className="noteTools">
                <button className="blue" onClick={() => restore()}>
                  恢复
                </button>
                <button className="link" onClick={() => ask(row.name)}>
                  永久删除
                </button>
              </div>
            )}
          </div>
        )
      })}
    </details>
  )
}
export function ReportQuotes({
  project,
  insert,
}: {
  project: string
  insert: (value: string) => void
}) {
  const w = useWorkspace((s) => s.data)
  const notes = referringNotes(w, project)
  const [name, choose] = useState('')
  const [part, edit] = useState('')
  if (!notes.length) return null
  return (
    <details className="reportQuotes noteBlock">
      <summary>引用项目笔记 · {notes.length} 篇</summary>
      <p>
        只将你选定的文字加入报告。使用 AI 生成报告时，报告正文会交给所选模型。
      </p>
      <select
        aria-label="引用项目笔记"
        value={name}
        onChange={(e) => {
          choose(e.target.value)
          edit(
            e.target.value
              ? (w.notes[e.target.value] || '').slice(0, 1000)
              : '',
          )
        }}
      >
        <option value="">选择笔记</option>
        {notes.map((n) => (
          <option key={n}>{n}</option>
        ))}
      </select>
      {name && notes.includes(name) && (
        <>
          <label>
            引用片段（可编辑）
            <textarea
              rows={4}
              maxLength={2500}
              value={part}
              onChange={(e) => edit(e.target.value)}
            />
          </label>
          <div className="noteTools">
            <button
              disabled={!part.trim()}
              onClick={() => {
                insert(
                  '参考笔记 · ' +
                    name +
                    '\n\n' +
                    part
                      .trim()
                      .split('\n')
                      .map((l) => '> ' + l)
                      .join('\n'),
                )
                choose('')
                edit('')
              }}
            >
              插入报告
            </button>
            <small>默认截取前 1000 字</small>
          </div>
        </>
      )}
    </details>
  )
}
