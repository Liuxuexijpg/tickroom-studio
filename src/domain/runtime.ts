import type { Result } from './desktop.ts'

export interface Preferences {
  closeToTray: boolean
  startOnLogin: boolean
  notifications: boolean
  hideDetails: boolean
  reviewIdle: boolean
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
export type DayAction =
  | 'studio'
  | 'agenda'
  | 'insight'
  | 'capture'
  | 'extraWork'
  | 'assistantInbox'
  | 'inbox'
  | 'wrapUp'
  | 'learn'
  | 'focusNow'
export interface DayPlan {
  morning: string
  evening: string
  weekdaysOnly: boolean
  ideaKey?: boolean
  planKey?: boolean
}
export interface RuntimeState {
  home?: string
  routine: DayPlan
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
  | { kind: 'workCapture'; target?: string }
  | { kind: DayAction | 'settings' | 'focus' }
export type UpdateCommand = 'check' | 'download' | 'cancel' | 'install'
export interface NativeBridge {
  routine: (value: DayPlan) => Promise<Result<RuntimeState>>
  useLocal: () => Promise<Result<RuntimeState>>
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
