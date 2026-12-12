export type Area = 'work' | 'study' | 'life'
export type Room = Area | 'plan' | 'focus'
export type Page =
  | 'studio'
  | 'projects'
  | 'today'
  | 'timeline'
  | 'notes'
  | 'archive'
  | 'ai'
  | 'settings'
export type Mode = 'today' | 'week' | 'night'
export type Priority = 'high' | 'medium' | 'low'
export type Status = 'todo' | 'doing' | 'waiting'
export const acceptanceStates = {
  pending: '待验收',
  revision: '待整改',
  accepted: '已通过',
}
export interface Milestone {
  id: string
  title: string
  stageId?: string
  due: string
  deliverable: string
  criteria: string
  result: keyof typeof acceptanceStates
  record: string
}
export interface StagePlanDates {
  start: string
  end: string
}
export interface NoteLink {
  projectId: string
  taskId?: string
}
export interface Goal {
  id: string
  name: string
  pct: number
}
export interface Project {
  stagePlans?: Record<string, StagePlanDates>
  id: string
  name: string
  color: string
  stages: string[]
  stageIds?: string[]
  milestones?: Milestone[]
  stage: number
  progress: number
  block: string
  archived: boolean
  delivery: string
  due: string
  start: string
}
export const itemTypes = {
  task: '任务',
  bid: '投标事项',
  requirement: '需求',
  test: '测试项',
  bug: '缺陷',
  fix: '验收整改',
}
export type ItemType = keyof typeof itemTypes
export interface Task {
  milestoneId?: string
  itemType?: ItemType
  description?: string
  id: string
  title: string
  area: Area
  source: string
  priority: Priority
  status: Status
  done: boolean
  stageId?: string
  completedOn?: string
  due: string
}
export interface Topic {
  id: string
  name: string
  color: string
  notes: string[]
}
export interface Review {
  best: string
  stuck: string
  next: string
}
export interface Session {
  taskId?: string
  source: string
  start: number
  end: number
  round: boolean
}
export interface Timer {
  taskId?: string
  source: string
  minutes: number
  remaining: number
  started: number | null
  phase: 'idle' | 'running' | 'paused' | 'done'
}
export interface Workspace {
  goals?: Goal[]
  noteLinks?: Record<string, NoteLink>
  projects: Project[]
  tasks: Task[]
  topics: Topic[]
  notes: Record<string, string>
  reviews: Record<string, Review>
  reports: Record<string, string>
  drafts: Record<string, Review>
  timer: Timer
  sessions: Session[]
  seedDay: string
  dark: boolean
  shirt: string
}
export type Dialog =
  | { kind: 'search' }
  | {
      kind: 'task'
      milestoneId?: string
      ai?: boolean
      id?: string
      source?: string
      title?: string
      stageId?: string
      itemType?: ItemType
    }
  | { kind: 'stagePlan'; projectId: string; stageId: string }
  | { kind: 'deleteProject'; id: string }
  | { kind: 'milestone'; project?: string; id?: string }
  | { kind: 'create' }
  | { kind: 'project'; id?: string; ai?: boolean }
  | { kind: 'complete'; taskIds?: string[] }
  | { kind: 'report'; type: 'daily' | 'weekly' | 'stage'; project?: string }
  | { kind: 'note'; topic?: string }
  | { kind: 'focus'; ai?: boolean }
export type Drawer = { kind: 'project' | 'room'; id: string }
export const priorityLabels = { high: '高', medium: '中', low: '低' },
  statusLabels = { todo: '待处理', doing: '进行中', waiting: '等待中' }
export const areas = { work: '工作', study: '学习', life: '生活' },
  rooms = {
    work: '工作区',
    focus: '专注角',
    study: '学习区',
    plan: '规划区',
    life: '生活区',
  }
export const pages: [Page, string, string][] = [
  ['studio', 'home', '工作室'],
  ['projects', 'folder', '项目管理'],
  ['today', 'list', '任务清单'],
  ['timeline', 'gantt', '甘特时间轴'],
  ['notes', 'book', '双链笔记库'],
  ['archive', 'archive', '复盘与档案'],
  ['ai', 'spark', 'AI 助手'],
  ['settings', 'settings', '系统设置'],
]
export const emptyReview = (): Review => ({ best: '', stuck: '', next: '' })
