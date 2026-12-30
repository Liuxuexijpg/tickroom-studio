export type Area = 'work' | 'study' | 'life'
export type Room = Area | 'plan' | 'focus'
export type Page =
  | 'studio'
  | 'agenda'
  | 'projects'
  | 'today'
  | 'timeline'
  | 'study'
  | 'notes'
  | 'archive'
  | 'ai'
  | 'settings'
  | 'family'
export type Mode = 'today' | 'week' | 'night'
export type Priority = 'high' | 'medium' | 'low'
export type Status = 'todo' | 'doing' | 'waiting'
export const acceptanceStates = {
  pending: '待验收',
  revision: '待整改',
  conditional: '有条件通过',
  accepted: '已通过',
}
export interface ReviewRound {
  day?: string
  result: keyof typeof acceptanceStates
  criteria: string
  record: string
  reviewer?: string
  followUp?: string
  exception?: string
  openItems?: string[]
}
export interface Milestone extends Omit<ReviewRound, 'day' | 'openItems'> {
  formal?: boolean
  rounds?: ReviewRound[]
  id: string
  title: string
  stageId?: string
  due: string
  deliverable: string
  versions?: DeliveryVersion[]
}
export interface DeliveryVersion {
  id: string
  day: string
  label: string
  materials: string
  criteria: string
  changes: string
  result: keyof typeof acceptanceStates
  reason: string
  reviewer: string
  final: boolean
}
export interface StagePlanDates {
  start: string
  end: string
}
export interface NoteLink {
  projectId: string
  taskId?: string
}
export interface PlanWindow {
  weekdays: number[]
  startTime: string
  endTime: string
  avoidDeliveries: boolean
  spread: boolean
}
export interface Goal {
  achievedOn?: string
  planWindow?: PlanWindow
  autoProgress?: boolean
  area?: Area
  priority?: Priority
  due?: string
  id: string
  name: string
  pct: number
}
export const experienceLabels = {
  alias: '对外项目简称',
  domain: '行业与场景',
  level: '立项级别',
  amount: '合同金额（私密）',
  scale: '项目规模',
  role: '我的角色',
  scope: '职责范围',
  stack: '技术与方法',
  challenge: '难点与目标',
  action: '我的关键行动',
  outcome: '可验证成果',
  evidence: '证据与出处',
  growth: '能力成长',
}
export type Experience = Partial<
  Record<keyof typeof experienceLabels, string>
> & { resume?: string }
export const insightKinds = {
  idea: '随想',
  friend: '朋友交流',
  meeting: '会议启发',
  product: '产品参考',
  quote: '金句',
}
export interface Insight {
  id: string
  created: string
  kind: keyof typeof insightKinds
  text: string
  polished?: string
  reflection?: string
  obsidian?: import('./insightArchive.ts').InsightLink
  friend?: {
    name: string
    impact: string
    thanks: 'none' | 'pending' | 'sent'
    thankedOn?: string
  }
  background?: string
  source?: string
  picture?: string
  tags?: string
  projectId?: string
  taskId?: string
  note?: string
  principle?: string
  question?: string
  action?: string
  reviewOn?: string
  reviews: { day: string; reflection: string; next?: string }[]
}
export interface ReturnPoint {
  at: number
  text: string
  next: string
  taskId?: string
  milestoneId?: string
  note?: string
  by?: 'codex' | 'workbuddy' | 'model'
}
export interface Project {
  remindAfter?: string
  advancedOn?: string
  pinned?: boolean
  handovers?: {
    day: string
    from: string
    to: string
    summary: string
    moved: string[]
  }[]
  returnPoint?: ReturnPoint
  experience?: Experience
  stagePlans?: Record<string, StagePlanDates>
  id: string
  name: string
  color: string
  stages: string[]
  stageIds?: string[]
  milestones?: Milestone[]
  dueChanges?: { day: string; from: string; to: string; reason: string }[]
  receipts?: {
    day: string
    kind: 'received' | 'revoked'
    by: string
    evidence: string
    delivery: string
    due: string
  }[]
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
export const repeats = {
  daily: '每天',
  weekdays: '工作日',
  weekly: '每周',
  monthly: '每月',
}
export type Repeat = keyof typeof repeats
export interface Waiting {
  contact: string
  material: string
  // null explicitly disables reminders. Missing dates on older records stay unknown.
  followUp?: string | null
}
export interface WorkStamp {
  at: number
  minutes?: number
  origin: 'manual' | 'codex' | 'workbuddy' | 'assistant'
}
export interface Task {
  vaultCheck?: import('./checkLines.ts').VaultBinding
  dependsOn?: string[]
  dependencyHold?: 'todo' | 'doing'
  plannedEnd?: string
  parentId?: string
  plannedFor?: string
  plannedTime?: string
  scheduleHistory?: {
    day: string
    from: string
    to: string
    field: 'plan' | 'due'
  }[]
  workStamps?: Record<string, WorkStamp>
  practice?: { run: string; day: string; result?: string }
  mutedInFamily?: boolean
  followingId?: string
  scheduledDue?: string
  skippedDates?: string[]
  workLog?: import('./workCapture.ts').LogEntry[]
  waiting?: Waiting
  goalId?: string
  estimateMinutes?: number
  repeat?: Repeat
  time?: string
  anchorDay?: number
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
export interface ObsidianNote {
  vault: string
  file: string
}
export interface Topic {
  obsidian?: ObsidianNote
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
  knowledge?: Record<string, import('./knowledgeSchema.ts').NoteRecord>
  templates?: Record<string, { name: string; stages: string[] }>
  operations?: Record<string, import('./operation.ts').Operation>
  inbox?: Record<string, import('./inbox.ts').Thought>
  nowOnly?: boolean
  practice?: import('./practice.ts').Journal
  insights?: Insight[]
  studyTopic?: string
  obsidianVault?: string
  goals?: Goal[]
  noteLinks?: Record<string, NoteLink>
  projects: Project[]
  tasks: Task[]
  topics: Topic[]
  notes: Record<string, string>
  reviews: Record<string, Review>
  reports: Record<string, string>
  retiredWork?: Record<string, string>
  reportDrafts?: Record<string, { title: string; body: string; at: number }>
  drafts: Record<string, Review>
  timer: Timer
  sessions: Session[]
  seedDay: string
  dark: boolean
  shirt: string
}
export type Dialog =
  | {
      kind: 'extraWork'
      session?: string
      projectId?: string
      title?: string
      minutes?: number
      day?: string
    }
  | { kind: 'returnPoint'; projectId: string; taskId?: string }
  | { kind: 'assistantInbox' }
  | { kind: 'inbox' }
  | { kind: 'scheduleTask'; task: Task; day: string }
  | { kind: 'version'; project: string; node: string; version?: string }
  | { kind: 'handover'; project: string }
  | { kind: 'wrapUp' }
  | {
      kind: 'workCapture'
      target?: string
      incoming?: import('./workCapture.ts').WorkBatch
    }
  | { kind: 'insight'; id?: string; project?: string; review?: boolean }
  | { kind: 'experience'; id: string }
  | { kind: 'feedback' }
  | { kind: 'waiting'; project?: string }
  | { kind: 'planner'; goalId?: string; prompt?: string }
  | { kind: 'capture' }
  | { kind: 'goal'; id?: string; due?: string; area?: Area }
  | { kind: 'topic'; id?: string }
  | { kind: 'binding'; topic: string }
  | { kind: 'studyPlan'; topic: string }
  | { kind: 'vault' }
  | { kind: 'search' }
  | {
      kind: 'task'
      split?: boolean
      enterWaiting?: boolean
      quick?: boolean
      practice?: Task['practice']
      insightId?: string
      fromInbox?: { id: string; expected: import('./inbox.ts').Thought }
      due?: string
      milestoneId?: string
      ai?: boolean
      id?: string
      source?: string
      title?: string
      description?: string
      stageId?: string
      itemType?: ItemType
    }
  | { kind: 'stagePlan'; projectId: string; stageId: string }
  | { kind: 'deleteProject'; id: string }
  | { kind: 'milestone'; project?: string; id?: string }
  | { kind: 'create' }
  | { kind: 'project'; id?: string; ai?: boolean; prompt?: string }
  | { kind: 'complete'; taskIds?: string[]; prompt?: string }
  | { kind: 'savedReport'; id: string }
  | {
      kind: 'report'
      type: 'daily' | 'weekly' | 'stage'
      project?: string
      resume?: string
    }
  | { kind: 'note'; topic?: string }
  | { kind: 'focus'; ai?: boolean; prompt?: string }
export type Drawer = { kind: 'project' | 'room'; id: string; stage?: string }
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
  ['agenda', 'calendar', '总日程'],
  ['projects', 'folder', '项目管理'],
  ['today', 'list', '任务清单'],
  ['timeline', 'gantt', '甘特时间轴'],
  ['study', 'study', '学习中心'],
  ['notes', 'book', '知识库'],
  ['family', 'family', '家庭空间'],
  ['archive', 'archive', '复盘与档案'],
  ['ai', 'spark', 'AI 助手'],
  ['settings', 'settings', '系统设置'],
]
export const emptyReview = (): Review => ({ best: '', stuck: '', next: '' })
