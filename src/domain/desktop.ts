import type { ScanQuery, ScanResult, WorkBatch } from './workCapture.ts'
import type {
  InspectRequest,
  NoteResult,
  AppendRequest,
  AppendPreview,
} from './insightArchive.ts'
import type { ModelChange, ModelInfo } from './aiAccess.ts'
import type { FeedbackChange, IssueBook } from './feedback.ts'
import type { VaultIndex } from './obsidian.ts'
import type { NativeBridge } from './runtime.ts'
import type { Connection } from '../features/ai/client.ts'
import type { Workspace } from './model.ts'

export interface StorageInfo {
  profileDirectory?: string
  development?: boolean
  database: string
  defaultDatabase: string
  vaultRoot: string
  reportFolder: string
  autoArchive: boolean
  version: string
  hasRecovery: boolean
}
export interface DatabaseState {
  revision: number
  data: Workspace | null
}
export type Result<T> = { ok: true; value: T } | { ok: false; error: string }
export type DesktopAction =
  | 'chooseDatabase'
  | 'defaultDatabase'
  | 'chooseVault'
  | 'forgetVault'
  | 'openDatabaseFolder'
  | 'openProfileFolder'
  | 'openReportFolder'
  | 'restorePrevious'
import type { Companion, OnDeskRequest } from './companion.ts'
export interface Desktop extends NativeBridge, Companion {
  projectFiles?: (input: unknown) => Promise<boolean>
  scanWork: (query: ScanQuery) => Promise<Result<ScanResult>>
  workDestinations: () => Promise<Result<string[]>>
  sendWork: (origin: string, batch: WorkBatch) => Promise<Result<boolean>>
  openCloud: (origin: string) => Promise<Result<string>>
  modelSettings: (change?: ModelChange) => Promise<Result<ModelInfo>>
  chat: (
    id: string,
    config: Connection,
    key: string,
    instruction: string,
    input: string,
  ) => Promise<Result<string>>
  cancelChat: (id: string) => Promise<Result<boolean>>
  snapshots: () => Promise<Result<{ day: string; revision: number }[]>>
  snapshot: (
    day: string,
  ) => Promise<Result<{ savedAt: string; data: Workspace }>>
  feedback: (change?: FeedbackChange) => Promise<Result<IssueBook>>
  load: () => Result<DatabaseState>
  save: (revision: number, next: Workspace, restore: boolean) => Result<number>
  info: () => Promise<Result<StorageInfo>>
  action: (command: DesktopAction) => Promise<Result<StorageInfo>>
  configureArchive: (
    folder: string,
    auto: boolean,
  ) => Promise<Result<StorageInfo>>
  exportReport: (name: string) => Promise<Result<string>>
  insightFile: (request: InspectRequest) => Promise<Result<NoteResult>>
  previewAppend: (file: string) => Promise<Result<AppendPreview>>
  appendNote: (request: AppendRequest) => Promise<Result<NoteResult>>
  indexVault: () => Promise<Result<VaultIndex>>
  openNote: (url: string) => Promise<Result<boolean>>
}
export async function openLocal(what: 'studio' | 'settings' | 'workCapture') {
  const inbox = window.tickroomInbox
  try {
    if (await inbox?.open?.(what)) return
  } catch {}
  window.alert(
    '无法切换到本机。请确认当前窗口已登录常用账号，且没有其他弹窗，再点击重试。',
  )
}
declare global {
  interface Window {
    tickroom?: Desktop
    tickroomInbox?: {
      projectFiles?: (input: unknown) => Promise<boolean>
      onDeskRequest?: OnDeskRequest
      status?: (identity: string) => Promise<{
        state: 'current' | 'different' | 'other'
        switched?: boolean
        version: string
      }>
      remember?: (identity: string) => Promise<boolean>
      open?: (what: 'studio' | 'settings' | 'workCapture') => Promise<boolean>
      onToday?: (
        fn: (action: import('./runtime.ts').DayAction) => void,
      ) => () => void
      listen: (
        receive: (batch: unknown) => boolean,
        identity: () => string,
      ) => () => void
    }
  }
}
export function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(result.error)
  return result.value
}
