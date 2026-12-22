import type { Result } from './desktop.ts'

export interface Preferences {
  closeToTray: boolean
  startOnLogin: boolean
  notifications: boolean
  hideDetails: boolean
  autoCheck: boolean
}
export type Phase =
  | 'unsupported'
  | 'idle'
  | 'checking'
  | 'current'
  | 'available'
  | 'downloading'
  | 'ready'
  | 'verifying'
  | 'installing'
  | 'error'
export interface UpdateStatus {
  phase: Phase
  version?: string
  bytes?: number
  percent?: number
  message?: string
}
export interface RuntimeState {
  version: string
  packaged: boolean
  tray: boolean
  startupAvailable: boolean
  canNotify: boolean
  preferences: Preferences
  update: UpdateStatus
  warning: string
}
export type RuntimeIntent =
  | { kind: 'task'; id: string }
  | { kind: 'agenda' | 'settings' | 'focus' | 'workCapture' }
export type UpdateCommand = 'check' | 'download' | 'cancel' | 'install'
export interface NativeBridge {
  runtime: () => Promise<Result<RuntimeState>>
  preference: (
    name: keyof Preferences,
    value: boolean,
  ) => Promise<Result<RuntimeState>>
  update: (command: UpdateCommand) => Promise<Result<RuntimeState>>
  releases: () => Promise<Result<boolean>>
  testNotification: () => Promise<Result<boolean>>
  onRuntime: (callback: (state: RuntimeState) => void) => () => void
  onIntent: (callback: (intent: RuntimeIntent) => void) => () => void
}
