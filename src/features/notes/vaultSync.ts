import { useEffect } from 'react'
import { create } from 'zustand'
import {
  vaultLines,
  type CheckRequest,
  type CheckReply,
  type VaultBinding,
} from '../../domain/checkLines'
import { api, cloud, useCloud } from '../../store/cloud'
import {
  useWorkspace,
  update,
  useUI,
  confirmWrite,
} from '../../store/workspace'
import { useNoteAccess } from './useObsidian'
import type { Task, Workspace } from '../../domain/model'
import { insertTask, setFromCheck } from '../../domain/knowledge'
import { same } from '../../domain/cloud'

type LinkState = { busy?: boolean; last?: string; error?: string }
export const useChecks = create<{ items: Record<string, LinkState> }>(() => ({
  items: {},
}))
function status(key: string, data: LinkState) {
  useChecks.setState((s) => ({ items: { ...s.items, [key]: data } }))
}
export function importVaultCheck(
  w: Workspace,
  name: string,
  body: string,
  title: string,
  source: string,
  id: string,
) {
  const line = vaultLines(body).find((x) => x.title === title && x.unique)
  if (
    !line ||
    w.tasks.some(
      (t) => t.vaultCheck?.file === name && t.vaultCheck.title === title,
    )
  )
    throw Error('待办重名或已经关联。')
  const task = insertTask(w, source, id, title, line.done)
  task.vaultCheck = {
    file: name,
    title,
    synced: line.done,
    key: crypto.randomUUID(),
  }
  return { ...w, tasks: [...w.tasks, task] }
}
function active() {
  const { account, identity, phase, pending } = useCloud.getState()
  if (
    cloud &&
    account === 1 &&
    identity &&
    phase === 'ready' &&
    !pending &&
    !useWorkspace.getState().preview
  )
    return identity
}
// A backup or a second device must never enable unattended Markdown writes.
// Store only a device-local approval bound to this account, task, file and label.
async function approvalKey(owner: string, t: Task, b: VaultBinding) {
  const raw = JSON.stringify([owner, t.id, b.key, b.file, b.title])
  const data = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(raw),
  )
  return (
    'tickroom.check.' +
    Array.from(new Uint8Array(data), (x) =>
      x.toString(16).padStart(2, '0'),
    ).join('')
  )
}
export async function automatic(t: Task, value?: boolean) {
  const owner = useCloud.getState().identity
  if (!owner || !t.vaultCheck) return false
  try {
    const key = await approvalKey(owner, t, t.vaultCheck)
    if (value === true) localStorage.setItem(key, '1')
    if (value === false) localStorage.removeItem(key)
    if (value !== undefined)
      window.dispatchEvent(new Event('tickroom:check-mode'))
    return localStorage.getItem(key) === '1'
  } catch {
    return false
  }
}
const check = (r: CheckRequest) => api<CheckReply>('obsidian/check', 'POST', r)
export async function syncCheck(task: Task, manual = false) {
  const link = task.vaultCheck
  if (!link || useChecks.getState().items[link.key]?.busy) return
  const owner = active()
  if (!owner) {
    if (manual) status(link.key, { error: '请先等个人云同步完成。' })
    return
  }
  status(link.key, { busy: true })
  function verify() {
    if (
      active() !== owner ||
      !same(
        task,
        useWorkspace.getState().data.tasks.find((t) => t.id === task.id),
      )
    )
      throw Error('任务或账号已变化，稍后再核对。')
  }
  const state = () => active() === owner
  try {
    if (!manual && (!(await automatic(task)) || useUI.getState().dialog)) {
      status(link.key, {})
      return
    }
    verify()
    const message = {
      taskId: task.id,
      key: link.key,
      synced: link.synced,
      expected: task.done,
    }
    const remote = await check(message)
    verify()
    if (remote.status !== 'ready')
      throw Error(
        remote.status === 'missing'
          ? '待办已改名、重名或在受管理的正文内。保留两端内容，请手动核对。'
          : remote.status === 'unavailable'
            ? '主库暂不可用，请确认文件位置和读写权限。'
            : '记录已变化，请刷新后核对。',
      )
    let done = task.done
    if (task.done === link.synced) {
      done = remote.done
    } else if (remote.done !== task.done) {
      if (!manual && (!(await automatic(task)) || useUI.getState().dialog)) {
        status(link.key, {})
        return
      }
      verify()
      const result = await check({ ...message, version: remote.version })
      if (result.status !== 'written')
        throw Error('笔记或任务在核对期间已变化，请刷新后重试。')
    }
    verify()
    let hint = '勾选一致'
    if (link.synced !== done) {
      if (!manual && useUI.getState().dialog)
        throw Error('请在结束编辑后再核对。')
      hint = task.done === done ? '已更新笔记' : '已按笔记更新任务'
      update((w) => {
        const next = setFromCheck(w, task.id, done)
        return {
          ...next,
          tasks: next.tasks.map((t) =>
            t.id === task.id
              ? { ...t, vaultCheck: { ...link, synced: done } }
              : t,
          ),
        }
      })
      await confirmWrite((w) =>
        w.tasks.some(
          (t) =>
            t.id === task.id &&
            t.done === done &&
            t.vaultCheck?.key === link.key &&
            t.vaultCheck.synced === done,
        ),
      )
    }
    if (state()) {
      status(link.key, {
        last: hint + ' · ' + new Date().toTimeString().slice(0, 5),
      })
      if (link.synced !== done || manual)
        window.dispatchEvent(
          new CustomEvent('tickroom:checkbox', { detail: link.file }),
        )
    }
  } catch (e) {
    if (useCloud.getState().identity === owner)
      status(link.key, {
        error:
          e instanceof Error && /^[\u4e00-\u9fff]/.test(e.message)
            ? e.message
            : '未能确认结果，请重新核对。',
      })
  }
}
const due = new Map<string, number>()
export function useVaultSync() {
  const owner = useCloud((s) => s.identity)
  const ready = useCloud((s) => s.phase === 'ready' && !s.pending)
  const available = useNoteAccess()?.canAppend
  const tasks = useWorkspace((s) => s.data.tasks)
  const modal = useUI((s) => !!s.dialog)
  useEffect(() => {
    due.clear()
    useChecks.setState({ items: {} })
  }, [owner])
  useEffect(() => {
    if (
      !cloud ||
      !ready ||
      !available ||
      !owner ||
      modal ||
      !tasks.some((t) => t.vaultCheck)
    )
      return
    let closed = false,
      busy = false
    async function run() {
      if (closed || busy || document.hidden || active() !== owner) return
      busy = true
      try {
        const next = tasks
          .filter(
            (t) =>
              t.vaultCheck &&
              !t.repeat &&
              !useWorkspace
                .getState()
                .data.projects.some((p) => p.id === t.source && p.archived),
          )
          .sort(
            (a, b) =>
              Number(b.done !== b.vaultCheck!.synced) -
              Number(a.done !== a.vaultCheck!.synced),
          )
        let count = 0
        for (const task of next) {
          if (
            closed ||
            !active() ||
            document.hidden ||
            useUI.getState().dialog ||
            count >= 8
          )
            return
          const link = task.vaultCheck!
          const key = link.key + String(task.done) + String(link.synced)
          if ((due.get(key) || 0) > Date.now() || !(await automatic(task)))
            continue
          for (const k of due.keys())
            if (k !== key && k.startsWith(link.key)) due.delete(k)
          if (closed || active() !== owner) return
          due.set(
            key,
            Date.now() + (task.done === link.synced ? 180000 : 45000),
          )
          count++
          await syncCheck(task)
        }
      } finally {
        busy = false
      }
    }
    const first = setTimeout(run, 1700)
    const poll = setInterval(run, 35000)
    const wake = () => {
      if (!document.hidden) void run()
    }
    document.addEventListener('visibilitychange', wake)
    return () => {
      closed = true
      clearTimeout(first)
      clearInterval(poll)
      document.removeEventListener('visibilitychange', wake)
    }
  }, [owner, ready, tasks, available, modal])
}
