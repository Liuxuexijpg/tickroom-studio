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
export interface Project {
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
  source: string
  start: number
  end: number
  round: boolean
}
export interface Timer {
  source: string
  minutes: number
  remaining: number
  started: number | null
  phase: 'idle' | 'running' | 'paused' | 'done'
}
export interface Workspace {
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
  | {
      kind: 'task'
      ai?: boolean
      id?: string
      source?: string
      title?: string
      stageId?: string
      itemType?: ItemType
    }
  | { kind: 'deleteProject'; id: string }
  | { kind: 'milestone'; project?: string; id?: string }
  | { kind: 'create' }
  | { kind: 'project'; id?: string; ai?: boolean }
  | { kind: 'complete'; source?: string; workOnly?: boolean; itemType?: string }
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
export const goals = [
  {
    name: '作品集上线',
    pct: 60,
    steps: ['域名设计', '3 个案例', '上线'],
    done: 2,
  },
  {
    name: '软考高级',
    pct: 30,
    steps: ['教材一轮', '真题 5 套', '论文'],
    done: 1,
  },
  {
    name: '跑完半马',
    pct: 45,
    steps: ['周跑 20km', '10km 测试', '报名'],
    done: 1,
  },
]
export const agenda = [
  ['10:00', '官网客户周会', '工作'],
  ['15:00', 'OA 需求评审', '工作'],
  ['19:30', '夜跑 5km', '生活'],
  ['21:00', 'Tauri 源码阅读', '学习'],
]
export const emptyReview = (): Review => ({ best: '', stuck: '', next: '' })
