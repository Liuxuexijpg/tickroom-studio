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
export interface Desktop extends NativeBridge {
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
declare global {
  interface Window {
    tickroom?: Desktop
    tickroomInbox?: {
      listen: (receive: (batch: unknown) => boolean) => () => void
    }
  }
}
export function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(result.error)
  return result.value
}
