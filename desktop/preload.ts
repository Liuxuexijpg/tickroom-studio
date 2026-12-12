import { contextBridge, ipcRenderer } from 'electron'
import type { Desktop } from '../src/domain/desktop.ts'

// The page gets a fixed set of operations. Paths are selected by native dialogs in main.
const bridge: Desktop = {
  chat: (id, config, key, instruction, input) =>
    ipcRenderer.invoke('model:chat', id, config, key, instruction, input),
  cancelChat: (id) => ipcRenderer.invoke('model:cancel', id),
  load: () => ipcRenderer.sendSync('workspace:load'),
  save: (revision, data, restore) =>
    ipcRenderer.sendSync('workspace:save', revision, data, restore),
  info: () => ipcRenderer.invoke('storage:info'),
  action: (command) => ipcRenderer.invoke('storage:action', command),
  configureArchive: (folder, auto) =>
    ipcRenderer.invoke('storage:archive', folder, auto),
  exportReport: (name) => ipcRenderer.invoke('report:export', name),
  openNote: (url) => ipcRenderer.invoke('obsidian:open', url),
}
contextBridge.exposeInMainWorld('tickroom', bridge)
