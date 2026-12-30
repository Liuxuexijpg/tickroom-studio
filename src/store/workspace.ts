import {
  confirmCloudWrite,
  cloud,
  connectCloud,
  queueCloud,
  restoreCloud,
  useCloud,
} from './cloud'
import { deliveryExample } from '../domain/deliveryExample'
import { withProgress } from '../domain/planner'
import { create } from 'zustand'
import { unwrap, type StorageInfo } from '../domain/desktop'
import { initialWorkspace, blankWorkspace } from '../domain/seed'
import { setVaultIndex } from './vault'
import { projectCheckmarks } from '../domain/knowledge'
import { reconcile, canComplete } from '../domain/dependencies'
import { trackDates } from '../domain/scheduling'
import { replaceTask } from '../domain/taskList'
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
  // Only the personal workspace participates in persistence and network I/O.
  preview?: {
    personal: Workspace
    returnTo: Page
    note: string
    library: UI['library']
    mode: Mode
  }
  update: (change: (data: Workspace) => Workspace) => void
}
export const storageKey = 'tickroom.workspace.v1'
export const desktop = window.tickroom
let revision = 0
interface StorageState {
  firstRun: boolean
  fatal: string
  unsaved: string
  info?: StorageInfo
}
export const useStorage = create<StorageState>(() => ({
  firstRun: false,
  fatal: '',
  unsaved: '',
}))
export async function refreshStorage() {
  if (desktop) useStorage.setState({ info: unwrap(await desktop.info()) })
}
function browserData() {
  const raw = localStorage.getItem(storageKey)
  if (!raw) return initialWorkspace()
  const saved = JSON.parse(raw)
  if (saved.version !== 1 || !saved.state?.data?.tasks)
    throw Error('无法识别当前工作区，请检查备份。')
  return saved.state.data as Workspace
}
function start() {
  if (cloud) return blankWorkspace()
  try {
    if (!desktop) {
      if (location.protocol === 'tickroom:')
        throw Error('本地存储组件未就绪，请重启应用。')
      return browserData()
    }
    const current = unwrap(desktop.load())
    revision = current.revision
    if (!current.data) useStorage.setState({ firstRun: true })
    return current.data || blankWorkspace()
  } catch {
    useStorage.setState({
      fatal:
        '无法打开已保存的工作区。原数据未改动，请检查磁盘、浏览器存储权限或备份后重新打开。',
    })
    return blankWorkspace()
  }
}
function persist(data: Workspace, restore = false) {
  if (useStorage.getState().fatal) throw Error('工作区无法写入。')
  if (desktop) revision = unwrap(desktop.save(revision, data, restore))
  else
    localStorage.setItem(
      storageKey,
      JSON.stringify({ state: { data }, version: 1 }),
    )
  useStorage.setState({ unsaved: '', firstRun: false })
}
function trySave(data: Workspace) {
  if (cloud) {
    queueCloud(data)
    return
  }
  try {
    persist(data)
  } catch (err) {
    useStorage.setState({
      unsaved:
        desktop && err instanceof Error
          ? err.message
          : '请检查浏览器剩余空间与存储权限。',
    })
  }
}
export const useWorkspace = create<Store>()((set, get) => ({
  data: start(),
  update: (change) => {
    const current = get().data
    const projected = reconcile(trackDates(current, change(current)))
    const next =
      projected.tasks !== current.tasks || projected.notes !== current.notes
        ? projectCheckmarks(projected)
        : projected
    if (next === current) return
    const data =
      next.tasks !== current.tasks || next.goals !== current.goals
        ? withProgress(next)
        : next
    if (!get().preview) trySave(data)
    set({ data })
  },
}))
export async function confirmWrite(contains: (w: Workspace) => boolean) {
  if (useWorkspace.getState().preview) return
  if (cloud) return confirmCloudWrite(contains)
  const { unsaved, fatal } = useStorage.getState()
  if (unsaved || fatal || !contains(personalWorkspace()))
    throw Error(unsaved || fatal || '内容已变化，请重新核对。')
}
export function personalWorkspace() {
  const current = useWorkspace.getState()
  return current.preview?.personal ?? current.data
}
function receivePersonal(data: Workspace) {
  useWorkspace.setState((s) =>
    s.preview ? { preview: { ...s.preview, personal: data } } : { data },
  )
}
export function reloadBrowserWorkspace() {
  if (desktop || cloud || useStorage.getState().unsaved) return
  try {
    receivePersonal(browserData())
  } catch {
    useStorage.setState({
      fatal: '另一个窗口的工作区格式无法识别，请重新打开。',
    })
  }
}
export function retrySave() {
  trySave(personalWorkspace())
}
export function update(change: (w: Workspace) => Workspace) {
  useWorkspace.getState().update(change)
}
export async function restoreWorkspace(data: Workspace, expected = -1) {
  if (useWorkspace.getState().preview) throw Error('请先退出示例再恢复备份。')
  if (cloud) await restoreCloud(data, expected)
  else {
    persist(data, true)
    useWorkspace.setState({ data })
  }
  if (desktop) void refreshStorage()
  setVaultIndex(null)
  ui({
    drawer: null,
    dialog: null,
    undo: null,
    toast: '',
    note: Object.keys(data.notes)[0] || '',
  })
}
interface UI {
  quickContext?: { page: Page; due: string; source?: string }
  timelineProject?: string
  studyView?: 'practice' | 'topics' | 'digest'
  studyMaterial?: { name: string; text: string }
  library: 'internal' | 'obsidian' | 'insights'
  page: Page
  mode: Mode
  drawer: Drawer | null
  dialog: Dialog | null
  large: boolean
  undo: (() => void) | null
  toast: string
  note: string
  wander: Room
  set: (p: Partial<Omit<UI, 'set'>>) => void
}
export const useUI = create<UI>((set) => ({
  library: 'internal',
  page: 'studio',
  mode: 'today',
  drawer: null,
  dialog: null,
  large: false,
  undo: null,
  toast: '',
  note: '插件机制',
  wander: 'work',
  set: (p) => set(p),
}))
export const ui = (p: Partial<Omit<UI, 'set'>>) => useUI.getState().set(p)
export const navigate = (page: Page) =>
  ui({
    page,
    drawer: null,
    dialog: null,
    large: false,
    timelineProject: undefined,
    studyMaterial: undefined,
  })
export function openPractice(name?: string, body?: string) {
  const selection = window.getSelection()?.toString().trim()
  const text =
    selection && body?.includes(selection)
      ? selection
      : body?.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '').trim()
  navigate('study')
  ui({
    studyView: 'practice',
    studyMaterial:
      name && text
        ? { name: name.slice(0, 100), text: text.slice(0, 6000) }
        : undefined,
  })
}
export function openStudyDigest() {
  navigate('study')
  ui({ studyView: 'digest' })
}
export function openTimeline(id?: string) {
  ui({
    page: 'timeline',
    timelineProject: id,
    drawer: null,
    dialog: null,
    large: false,
  })
}
export function enterExample() {
  const { data, preview } = useWorkspace.getState()
  if (preview) return
  if (
    useStorage.getState().unsaved ||
    (cloud && useCloud.getState().phase !== 'ready')
  )
    return notify('请先保存或同步工作区，再查看示例。')
  const { page, note, library, mode } = useUI.getState()
  const sample = deliveryExample()
  useWorkspace.setState({
    data: { ...sample, dark: data.dark },
    preview: { personal: data, returnTo: page, note, library, mode },
  })
  ui({
    note: Object.keys(sample.notes)[0],
    library: 'internal',
    mode: 'today',
    undo: null,
    toast: '',
  })
  openTimeline(sample.projects[0].id)
}
export function exitExample() {
  const { preview } = useWorkspace.getState()
  if (!preview) return
  useWorkspace.setState({ data: preview.personal, preview: undefined })
  ui({
    note: preview.note,
    library: preview.library,
    mode: preview.mode,
    undo: null,
    toast: '',
  })
  navigate(preview.returnTo)
  settleFocus(Date.now())
}
export function openDelivery({
  id,
  milestoneId,
}: {
  id: string
  milestoneId?: string
}) {
  if (milestoneId)
    ui({ dialog: { kind: 'milestone', project: id, id: milestoneId } })
  else ui({ drawer: { kind: 'project', id } })
}
let toastTimer: ReturnType<typeof setTimeout>
export function notify(toast: string, undo: (() => void) | null = null) {
  if (useStorage.getState().unsaved) toast = '本次更改尚未保存，请检查存储。'
  ui({ toast, undo })
  clearTimeout(toastTimer)
  toastTimer = setTimeout(
    () => ui({ toast: '', undo: null }),
    undo ? 5500 : 2400,
  )
}
export function toggleTask(id: string) {
  const w = useWorkspace.getState().data
  const t = w.tasks.find((t) => t.id === id)
  if (!t || w.projects.some((p) => p.id === t.source && p.archived)) return
  if (!t.done && !canComplete(w, t))
    return notify('还有前置任务未完成，请先处理依赖。')
  const next = {
    ...t,
    done: !t.done,
    completedOn: t.done ? undefined : dateKey(),
  }
  const ended =
    w.timer.taskId === id &&
    next.done &&
    ['running', 'paused'].includes(w.timer.phase)
  const changed = replaceTask(w, next, Date.now())
  const saved = changed.tasks[w.tasks.indexOf(t)]
  const created = changed.tasks[w.tasks.length]
  update(() => changed)
  notify(
    (created
      ? '已排下次 ' + created.due
      : next.done
        ? '已完成'
        : '已重新打开') +
      (ended ? '，本轮专注已结束' : '') +
      ' · ' +
      next.title,
    () => {
      const latest = useWorkspace.getState().data
      if (
        !latest.tasks.includes(saved) ||
        (created &&
          (!latest.tasks.includes(created) ||
            latest.timer.taskId === created.id ||
            latest.sessions.some((s) => s.taskId === created.id) ||
            Object.values(latest.noteLinks || {}).some(
              (n) => n.taskId === created.id,
            ))) ||
        latest.projects.some((p) => p.id === next.source && p.archived)
      )
        return notify('任务已变更，无法撤销')
      update((data) =>
        replaceTask(
          created
            ? { ...data, tasks: data.tasks.filter((task) => task !== created) }
            : data,
          t,
          Date.now(),
        ),
      )
      notify('已撤销任务状态变更')
    },
  )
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
export function toggleFocus(source?: string, taskId?: string, budget?: number) {
  const w = useWorkspace.getState().data,
    t = w.timer
  const target = taskId || (t.phase === 'paused' ? t.taskId : undefined)
  if (
    target &&
    !w.tasks.some(
      (task) => task.id === target && !task.done && task.status !== 'waiting',
    )
  ) {
    notify('请先确认任务可执行，再开始专注')
    return
  }
  if (
    source &&
    (source !== t.source || (taskId && taskId !== t.taskId)) &&
    ['running', 'paused'].includes(t.phase)
  ) {
    notify('请先结束当前专注')
    return
  }
  if (t.phase === 'running') {
    if (!source) update((w) => finishSegment(w, Date.now(), false))
    else notify('当前专注正在进行中')
    return
  }
  update((w) => ({
    ...w,
    studyTopic: w.topics.some((topic) => topic.id === (source || t.source))
      ? source || t.source
      : w.studyTopic,
    timer: {
      ...t,
      source: source || t.source,
      taskId: t.phase === 'paused' ? t.taskId : taskId,
      phase: 'running',
      started: Date.now(),
      minutes: t.phase === 'paused' ? t.minutes : budget || t.minutes,
      remaining:
        t.phase === 'paused' ? t.remaining : (budget || t.minutes) * 60,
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
if (cloud)
  connectCloud({
    read: personalWorkspace,
    write: receivePersonal,
    editing: () =>
      !!useUI.getState().dialog ||
      !!document.querySelector(
        'dialog[open],input:focus,textarea:focus,select:focus',
      ),
  })
