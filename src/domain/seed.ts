import { dateKey, offsetDate } from './dates.ts'
import type {
  Workspace,
  Project,
  Task,
  Priority,
  Status,
  Area,
} from './model.ts'
export function initialWorkspace(): Workspace {
  const projectRows: [
    string,
    string,
    string,
    string[],
    number,
    number,
    string,
    string,
    number,
  ][] = [
    [
      'p1',
      '客户官网交付',
      '#ff8a4c',
      ['需求', '设计', '联调', '验收'],
      2,
      72,
      '',
      '官网 v1 验收包',
      2,
    ],
    [
      'p2',
      '数据看板 v2',
      '#22c39a',
      ['接口', '开发', '上线'],
      0,
      30,
      '等待后端接口文档',
      '看板接口联调',
      6,
    ],
    [
      'p3',
      '内部 OA 迭代',
      '#5b8cff',
      ['调研', '开发', '灰度'],
      1,
      48,
      '',
      'OA 审批提测',
      4,
    ],
  ]
  const projects: Project[] = projectRows.map(
    ([id, name, color, stages, stage, progress, block, delivery, offset]) => ({
      id,
      name,
      color,
      stages,
      stage,
      progress,
      block,
      delivery,
      due: offsetDate(offset),
      start: offsetDate(-Math.max(2, stage * 3)),
      archived: false,
    }),
  )
  const taskRows: [
    number,
    Area,
    string,
    string,
    boolean,
    Priority,
    Status,
    number,
  ][] = [
    [1, 'work', 'p1', '首页响应式适配', true, 'medium', 'todo', -1],
    [2, 'work', 'p1', '部署预览环境', false, 'high', 'doing', 0],
    [3, 'work', 'p2', '催后端给接口文档', false, 'high', 'todo', 0],
    [4, 'work', 'p3', '审批流表单联调', false, 'medium', 'doing', 1],
    [5, 'work', 'work', '回复财务报销邮件', true, 'low', 'todo', 0],
    [6, 'work', 'work', '整理周会纪要', false, 'medium', 'todo', 0],
    [7, 'work', 'work', '给新人开测试账号', false, 'low', 'todo', 1],
    [8, 'study', 's1', '读完 Tauri 插件文档', false, 'medium', 'doing', 0],
    [9, 'study', 's2', '跑通 RAG demo', false, 'low', 'todo', 2],
    [10, 'life', 'life', '交物业费', false, 'medium', 'todo', 0],
    [11, 'life', 'life', '给妈妈打电话', true, 'low', 'todo', 0],
    [12, 'life', 'life', '取快递', false, 'low', 'todo', 0],
    [13, 'work', 'p1', '打包并提交验收版本', false, 'medium', 'todo', 2],
    [14, 'work', 'p2', '联调指标查询接口', false, 'medium', 'waiting', 3],
    [15, 'work', 'p3', '整理灰度发布清单', false, 'low', 'todo', 3],
  ]
  const tasks: Task[] = taskRows.map(
    ([id, area, source, title, done, priority, status, offset]) => ({
      id: String(id),
      area,
      source,
      title,
      done,
      completedOn: done ? dateKey() : undefined,
      priority,
      status,
      due: offsetDate(offset),
    }),
  )
  return {
    projects,
    tasks,
    topics: [
      {
        id: 's1',
        name: 'Tauri 2 深入',
        color: '#8d7cf0',
        notes: ['插件机制', 'IPC 通信'],
      },
      { id: 's2', name: 'RAG 检索增强', color: '#d77fb0', notes: ['RAG 入门'] },
    ],
    notes: {
      插件机制: '# Tauri 插件机制\n\n整理插件初始化流程，参见 [[IPC 通信]]。',
      'IPC 通信':
        '# IPC 通信\n\n记录前端与 Rust 的消息调用。参见 [[插件机制]]。',
      'RAG 入门': '# RAG 入门\n\n从检索、重排到生成。',
    },
    drafts: {},
    reviews: {},
    reports: {},
    seedDay: dateKey(),
    sessions: [],
    timer: {
      source: 'p1',
      minutes: 25,
      remaining: 1500,
      started: null,
      phase: 'idle',
    },
    dark: false,
    shirt: '#334155',
  }
}

export function blankWorkspace(): Workspace {
  return {
    projects: [],
    tasks: [],
    topics: [],
    notes: {},
    reviews: {},
    reports: {},
    drafts: {},
    sessions: [],
    seedDay: dateKey(),
    dark: false,
    shirt: '#334155',
    timer: {
      source: 'work',
      minutes: 25,
      remaining: 1500,
      started: null,
      phase: 'idle',
    },
  }
}
