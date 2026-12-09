import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { initialWorkspace } from '../domain/seed'
import { dateKey } from '../domain/dates'
import { finishSegment, remaining } from '../domain/focus'
import type {
  Workspace,
  Mode,
  Page,
  Dialog,
  Drawer,
  Room,
} from '../domain/model'
interface Store {
  data: Workspace
  update: (change: (data: Workspace) => Workspace) => void
}
export const storageKey = 'tickroom.workspace.v1'
export const useWorkspace = create<Store>()(
  persist(
    (set) => ({
      data: initialWorkspace(),
      update: (change) => set((s) => ({ data: change(s.data) })),
    }),
    { name: storageKey, version: 1, partialize: ({ data }) => ({ data }) },
  ),
)
export function update(change: (w: Workspace) => Workspace) {
  useWorkspace.getState().update(change)
}
interface UI {
  page: Page
  mode: Mode
  drawer: Drawer | null
  dialog: Dialog | null
  large: boolean
  toast: string
  note: string
  wander: Room
  set: (p: Partial<Omit<UI, 'set'>>) => void
}
export const useUI = create<UI>((set) => ({
  page: 'studio',
  mode: 'today',
  drawer: null,
  dialog: null,
  large: false,
  toast: '',
  note: '插件机制',
  wander: 'work',
  set: (p) => set(p),
}))
export const ui = (p: Partial<Omit<UI, 'set'>>) => useUI.getState().set(p)
export const navigate = (page: Page) =>
  ui({ page, drawer: null, dialog: null, large: false })
let toastTimer: ReturnType<typeof setTimeout>
export function notify(toast: string) {
  ui({ toast })
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => ui({ toast: '' }), 2400)
}
export function toggleTask(id: string) {
  update((w) => ({
    ...w,
    tasks: w.tasks.map((t) =>
      t.id === id
        ? { ...t, done: !t.done, completedOn: t.done ? undefined : dateKey() }
        : t,
    ),
  }))
}
export function setFocus(source: string, minutes: number) {
  update((w) =>
    ['idle', 'done'].includes(w.timer.phase)
      ? {
          ...w,
          timer: {
            source,
            minutes,
            remaining: minutes * 60,
            started: null,
            phase: 'idle',
          },
        }
      : w,
  )
}
export function toggleFocus(source?: string) {
  const w = useWorkspace.getState().data,
    t = w.timer
  if (
    source &&
    source !== t.source &&
    ['running', 'paused'].includes(t.phase)
  ) {
    notify('请先结束当前专注')
    return
  }
  if (t.phase === 'running') {
    if (!source) update((w) => finishSegment(w, Date.now(), false))
    return
  }
  update((w) => ({
    ...w,
    timer: {
      ...t,
      source: source || t.source,
      phase: 'running',
      started: Date.now(),
      remaining: t.phase === 'paused' ? t.remaining : t.minutes * 60,
    },
  }))
  ui({ mode: 'today', drawer: null, dialog: null })
}
export function endFocus() {
  update((w) => finishSegment(w, Date.now(), true))
}
export function settleFocus(now: number) {
  const w = useWorkspace.getState().data
  if (w.timer.phase === 'running' && remaining(w.timer, now) === 0) {
    update((w) => finishSegment(w, now, false))
    notify('本轮专注已完成')
  }
}
