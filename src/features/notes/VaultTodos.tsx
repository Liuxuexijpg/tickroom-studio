import { useEffect, useMemo, useState } from 'react'
import type { Task } from '../../domain/model'
import { vaultLines } from '../../domain/checkLines'
import { cloud, useCloud } from '../../store/cloud'
import {
  useWorkspace,
  notify,
  ui,
  update,
  confirmWrite,
} from '../../store/workspace'
import { SourceList } from './NoteBody'
import { useConfirmedAction } from '../worklog/commit'
import { automatic, importVaultCheck, syncCheck, useChecks } from './vaultSync'

function LinkControl({ task }: { task: Task }) {
  const binding = task.vaultCheck!
  const [auto, set] = useState(false)
  const [removed, ask] = useState(false)
  const state = useChecks((s) => s.items[binding.key])
  const [busy, toggle] = useState(false)
  const available = useCloud(
    (s) => s.phase === 'ready' && !s.pending && s.account === 1,
  )
  useEffect(() => {
    let valid = true
    const refresh = () =>
      void automatic(task).then((v) => {
        if (valid) set(v)
      })
    refresh()
    window.addEventListener('tickroom:check-mode', refresh)
    return () => {
      valid = false
      window.removeEventListener('tickroom:check-mode', refresh)
    }
  }, [task])
  const disabled = !!(busy || state?.busy || !available)
  return (
    <div className="vaultLink">
      <button
        className="link"
        onClick={() => ui({ dialog: { kind: 'task', id: task.id } })}
      >
        <b>
          {task.done ? '✓ ' : '○ '}
          {task.title}
        </b>
        <small>
          {binding.file}
          {task.title === binding.title ? '' : ' / ' + binding.title}
        </small>
      </button>
      <div className="noteTools">
        {removed ? (
          <>
            <button onClick={() => ask(false)}>取消</button>
            <button
              className="red"
              disabled={disabled}
              onClick={async () => {
                toggle(true)
                try {
                  const id = task.id
                  await automatic(task, false)
                  update((w) => ({
                    ...w,
                    tasks: w.tasks.map((t) =>
                      t.id === id && t.vaultCheck?.key === binding.key
                        ? { ...t, vaultCheck: undefined }
                        : t,
                    ),
                  }))
                  await confirmWrite(
                    (w) =>
                      !w.tasks.some(
                        (t) => t.id === id && t.vaultCheck?.key === binding.key,
                      ),
                  )
                  notify('联动已解除，笔记和任务保留')
                } catch {
                  notify('请核对同步状态')
                } finally {
                  toggle(false)
                }
              }}
            >
              确认解除，保留两端
            </button>
          </>
        ) : (
          <>
            <button
              disabled={disabled}
              onClick={() => void syncCheck(task, true)}
            >
              {state?.busy ? '正在核对…' : '核对勾选'}
            </button>
            <button
              aria-pressed={auto}
              disabled={disabled}
              onClick={async () => {
                toggle(true)
                const result = await automatic(task, !auto)
                set(result)
                toggle(false)
                if (auto === result)
                  notify('本设备无法变更自动核对，请检查浏览器存储设置。')
                else if (result) void syncCheck(task)
              }}
            >
              {auto ? '本机自动核对中' : '本机自动核对'}
            </button>
            <button
              className="link"
              disabled={disabled}
              onClick={() => ask(true)}
            >
              解除
            </button>
          </>
        )}
      </div>
      {!!state?.error ? (
        <p className="red" role="alert">
          {state.error}
        </p>
      ) : (
        <small role="status">
          {state?.last ||
            (task.done !== binding.synced ? '任务已更新，待核对' : '')}
        </small>
      )}
    </div>
  )
}
function ScopeText() {
  return (
    <small>
      核对时只同步这一行的勾选。任务状态变了就写回原行，只有笔记变了就更新任务。原文改名或重名时暂停。本机自动核对仅在刻间打开、前台可见且已联网时运行。
    </small>
  )
}
export function LinkedChecks() {
  const tasks = useWorkspace((s) => s.data.tasks)
  const preview = useWorkspace((s) => !!s.preview)
  const owner = useCloud((s) => s.account === 1)
  const linked = tasks.filter((t) => t.vaultCheck)
  if (!linked.length || !cloud || !owner || preview) return null
  return (
    <details className="noteBlock linkedChecks">
      <summary>Obsidian 待办 · {linked.length} 项</summary>
      <ScopeText />
      {linked.map((t) => (
        <LinkControl key={t.id} task={t} />
      ))}
    </details>
  )
}
export function VaultTodos({ file, body }: { file: string; body: string }) {
  const w = useWorkspace((s) => s.data)
  const rows = useMemo(() => vaultLines(body), [body])
  const here = w.tasks.filter((t) => t.vaultCheck?.file === file)
  const [title, select] = useState('')
  const [source, pick] = useState('work')
  const [auto, set] = useState(false)
  const job = useConfirmedAction()
  const candidates = rows.filter(
    (r) => !here.some((t) => t.vaultCheck?.title === r.title),
  )
  if (!rows.length && !here.length) return null
  function link() {
    const id = crypto.randomUUID()
    void job.submit(
      (w) => {
        const data = importVaultCheck(w, file, body, title, source, id)
        return {
          data,
          matches: (s) =>
            s.tasks.some(
              (t) =>
                t.id === id &&
                t.vaultCheck?.file === file &&
                t.vaultCheck.title === title,
            ),
        }
      },
      () => {
        const task = useWorkspace
          .getState()
          .data.tasks.find(
            (t) => t.vaultCheck?.file === file && t.vaultCheck?.title === title,
          )
        if (auto && task)
          void automatic(task, true).then((ok) => {
            if (ok) void syncCheck(task)
            else notify('已关联，未开启本机自动核对')
          })
        select('')
        set(false)
        notify('已从笔记建立任务')
      },
    )
  }
  return (
    <details className="noteBlock vaultTodos">
      <summary>
        笔记待办 · {rows.length} 行 · 已联动 {here.length}
      </summary>
      <ScopeText />
      <p>
        仅将选择的待办文字和相对路径保存到个人工作区。新任务首次采用原文的勾选状态。
      </p>
      {here.map((task) => (
        <LinkControl key={task.id} task={task} />
      ))}
      {!!candidates.length && (
        <fieldset disabled={job.busy}>
          <label>
            选择笔记待办
            <select value={title} onChange={(e) => select(e.target.value)}>
              <option value="">选择一行</option>
              {candidates.map((row) => (
                <option
                  key={row.number}
                  value={row.title}
                  disabled={!row.unique}
                >
                  {row.unique
                    ? row.done
                      ? '已勾选'
                      : '未勾选'
                    : '同名，请先区分'}{' '}
                  · {row.title}
                </option>
              ))}
            </select>
          </label>
          {title && (
            <>
              <label>
                任务归属
                <select value={source} onChange={(e) => pick(e.target.value)}>
                  <SourceList />
                </select>
              </label>
              <label className="tickChoice">
                <input
                  type="checkbox"
                  checked={auto}
                  onChange={(e) => set(e.target.checked)}
                />
                在本机自动核对这一行
              </label>
            </>
          )}
        </fieldset>
      )}
      {title && (
        <button
          disabled={
            job.sending ||
            !candidates.some((r) => r.title === title && r.unique)
          }
          className="primary"
          onClick={link}
        >
          {job.waiting ? '核对保存结果' : '新建任务并联动'}
        </button>
      )}
      {job.error && (
        <p role="alert" className="red">
          {job.error}
        </p>
      )}
    </details>
  )
}
