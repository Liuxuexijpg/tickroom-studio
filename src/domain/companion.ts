import type { Assistant, AssistantCall, Answer } from './agent.ts'
import type { Result } from './desktop.ts'
import type { UsageCommand, UsageView } from './usage.ts'

export interface WidgetSummary {
  title: string
  remaining: number
  phase: 'running' | 'paused' | 'idle' | 'done'
  due: number
  completed: number
  pending: number
}
export type DeskQuery =
  | { kind: 'focusSegments' }
  | { kind: 'idle'; range: import('./idle.ts').IdleRange }
  | { kind: 'dock'; hideDetails: boolean }
  | { kind: 'dockChange'; change: import('./dock.ts').DockChange }
  | { kind: 'summary'; hideDetails: boolean }
  | { kind: 'assistant'; call: AssistantCall }
export type OnDeskRequest = (
  reply: (q: DeskQuery) => Answer | Promise<Answer>,
  reset: (client?: Assistant) => void,
) => () => void
export interface CompanionInfo {
  widget: boolean
  path: string
  clients: Assistant[]
  readers: Assistant[]
  detected: Assistant[]
  recent: Partial<Record<Assistant, number>>
  warning: string
  home?: string
}
export interface Companion {
  onDeskRequest?: OnDeskRequest
  companion?: () => Promise<Result<CompanionInfo>>
  widget?: (enable: boolean) => Promise<Result<CompanionInfo>>
  assistant?: (
    client: Assistant,
    allow: boolean,
    readOnly?: boolean,
  ) => Promise<Result<CompanionInfo>>
  usage?: (change?: UsageCommand) => Promise<Result<UsageView>>
}
