import type { RuntimeState, RuntimeIntent } from '../src/domain/runtime.ts'
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { deskReceiver } from './deskPreload.ts'
import type { Desktop } from '../src/domain/desktop.ts'

// The page gets a fixed set of operations. Paths are selected by native dialogs in main.
const bridge: Desktop = {
  onDeskRequest: deskReceiver(() => 'local'),
  projectFiles: async (raw) => {
    if (!navigator.userActivation.isActive) return false
    const result = await ipcRenderer.invoke('files:open', raw)
    return result.ok && result.value === true
  },
  companion: () => ipcRenderer.invoke('companion:info'),
  widget: (v) => ipcRenderer.invoke('companion:widget', v),
  assistant: (client, allow, readOnly) =>
    ipcRenderer.invoke('companion:assistant', client, allow, readOnly),
  usage: (change) => ipcRenderer.invoke('companion:usage', change),
  scanWork: (query) => ipcRenderer.invoke('work:scan', query),
  workDestinations: () => ipcRenderer.invoke('work:destinations'),
  sendWork: (origin, batch) => ipcRenderer.invoke('work:send', origin, batch),
  openCloud: (origin) => ipcRenderer.invoke('cloud:open', origin),
  runtime: () => ipcRenderer.invoke('runtime:info'),
  routine: (value) => ipcRenderer.invoke('runtime:routine', value),
  useLocal: () => ipcRenderer.invoke('runtime:local'),
  preference: (name, value) =>
    ipcRenderer.invoke('runtime:preference', name, value),
  update: (cmd) => ipcRenderer.invoke('runtime:update', cmd),
  releases: () => ipcRenderer.invoke('runtime:releases'),
  testNotification: () => ipcRenderer.invoke('runtime:test'),
  onRuntime: (callback) => {
    const listen = (_event: IpcRendererEvent, state: RuntimeState) =>
      callback(state)
    ipcRenderer.on('runtime:changed', listen)
    return () => {
      ipcRenderer.removeListener('runtime:changed', listen)
    }
  },
  onIntent: (callback) => {
    const listen = (_event: IpcRendererEvent, intent: RuntimeIntent) =>
      callback(intent)
    ipcRenderer.on('runtime:intent', listen)
    return () => {
      ipcRenderer.removeListener('runtime:intent', listen)
    }
  },
  modelSettings: (change) => ipcRenderer.invoke('model:settings', change),
  chat: (id, config, key, instruction, input) =>
    ipcRenderer.invoke('model:chat', id, config, key, instruction, input),
  cancelChat: (id) => ipcRenderer.invoke('model:cancel', id),
  snapshots: () => ipcRenderer.invoke('snapshot:list'),
  snapshot: (day) => ipcRenderer.invoke('snapshot:read', day),
  feedback: (change) => ipcRenderer.invoke('feedback:book', change),
  load: () => ipcRenderer.sendSync('workspace:load'),
  save: (revision, data, restore) =>
    ipcRenderer.sendSync('workspace:save', revision, data, restore),
  info: () => ipcRenderer.invoke('storage:info'),
  action: (command) => ipcRenderer.invoke('storage:action', command),
  configureArchive: (folder, auto) =>
    ipcRenderer.invoke('storage:archive', folder, auto),
  exportReport: (name) => ipcRenderer.invoke('report:export', name),
  insightFile: (request) => ipcRenderer.invoke('obsidian:insight', request),
  previewAppend: (file) => ipcRenderer.invoke('obsidian:preview', { file }),
  appendNote: (request) => ipcRenderer.invoke('obsidian:append', request),
  indexVault: () => ipcRenderer.invoke('obsidian:index'),
  openNote: (url) => ipcRenderer.invoke('obsidian:open', url),
}
contextBridge.exposeInMainWorld('tickroom', bridge)
