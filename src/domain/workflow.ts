import { dateKey } from './dates.ts'
import { receipt, nodeDate } from './delivery.ts'
import type { Project, Workspace } from './model.ts'

export function stageName(project: Project | undefined, id?: string) {
  return project && id
    ? projectStages(project).find((stage) => stage.id === id)?.name
    : undefined
}

const fullCycle = [
  ['商机评估', '确认项目范围、预算和投标可行性'],
  ['投标准备', '整理招标响应矩阵、技术方案及报价'],
  ['投标与澄清', '递交标书并记录答疑与评标结果'],
  ['合同与立项', '确认合同范围、交付清单及分期验收条件'],
  ['需求分析', '与客户评审需求规格和验收用例'],
  ['方案与详细设计', '评审架构、接口和数据设计'],
  ['开发与单元测试', '完成代码评审并提交单元测试结果'],
  ['集成联调', '验证跨系统接口并记录联调结果'],
  ['系统与回归测试', '执行测试用例并关闭阻断性缺陷'],
  ['用户测试与阶段验收', '组织用户验收测试并签署本期验收单'],
  ['上线与试运行', '完成上线检查、回退预案和试运行记录'],
  ['终验与移交', '提交终验材料、运维手册和移交清单'],
  ['质保与运维', '跟踪质保问题并确认服务移交'],
] as const

export const workflows = [
  {
    id: 'contract',
    name: '对客软件交付 · 含投标',
    stages: fullCycle.map(([name]) => name),
  },
  {
    id: 'iteration',
    name: '内部产品迭代',
    stages: [
      '需求分析',
      '方案与详细设计',
      '开发与单元测试',
      '集成联调',
      '系统与回归测试',
      '上线与试运行',
      '迭代复盘',
    ],
  },
  { id: 'custom', name: '自定义流程', stages: ['项目启动'] },
]
export function stageSuggestion(name: string) {
  return fullCycle.find(([stage]) => stage === name)?.[1]
}
export interface StageRow {
  id: string
  name: string
}
export function projectStages(p: Project): StageRow[] {
  return p.stages.map((name, i) => ({
    name,
    id: p.stageIds?.[i] ?? 'legacy-' + i,
  }))
}

export function saveProject(
  w: Workspace,
  project: Project,
  editing: boolean,
): Workspace {
  if (!editing) return { ...w, projects: [...w.projects, project] }
  const existing = w.projects.find((p) => p.id === project.id)
  if (!existing) return w
  const ids = new Set(projectStages(project).map((stage) => stage.id))
  const detach = <T extends { stageId?: string }>(item: T): T =>
    item.stageId && !ids.has(item.stageId)
      ? { ...item, stageId: undefined }
      : item
  return {
    ...w,
    projects: w.projects.map((p) =>
      p.id === project.id
        ? {
            ...p,
            ...project,
            advancedOn:
              project.progress !== p.progress ||
              project.stage !== p.stage ||
              p.block !== project.block
                ? dateKey()
                : p.advancedOn,
            stagePlans:
              p.stagePlans &&
              Object.fromEntries(
                Object.entries(p.stagePlans).filter(([id]) => ids.has(id)),
              ),
            archived: p.archived,
            milestones: p.milestones?.map(detach),
          }
        : p,
    ),
    tasks: w.tasks.map((t) => (t.source === project.id ? detach(t) : t)),
  }
}
export function deleteProject(w: Workspace, id: string): Workspace {
  if (!w.projects.some((p) => p.id === id)) return w
  const projects = w.projects.filter((p) => p.id !== id)
  return {
    ...w,
    projects,
    ...(w.insights && {
      insights: w.insights.map((i) =>
        i.projectId === id
          ? { ...i, projectId: undefined, taskId: undefined }
          : i,
      ),
    }),
    noteLinks:
      w.noteLinks &&
      Object.fromEntries(
        Object.entries(w.noteLinks).filter(([, link]) => link.projectId !== id),
      ),
    tasks: w.tasks.filter((t) => t.source !== id),
    sessions: w.sessions.filter((s) => s.source !== id),
    timer:
      w.timer.source === id
        ? {
            ...w.timer,
            source:
              projects.find((p) => !p.archived)?.id ||
              w.topics[0]?.id ||
              'work',
            taskId: undefined,
            started: null,
            remaining: w.timer.minutes * 60,
            phase: 'idle',
          }
        : w.timer,
  }
}
export function projectDates(project: Project) {
  const dates = (project.milestones || []).map((m) => ({
    key: m.id,
    delivery: m.title,
    due: nodeDate(m),
    accepted: m.result === 'accepted',
  }))
  if (project.due)
    dates.push({
      key: 'delivery',
      delivery: project.delivery,
      due: project.due,
      accepted: !!receipt(project),
    })
  return dates.sort((a, b) => a.due.localeCompare(b.due))
}
export function nextDeliveryDate(p: Project) {
  return projectDates(p).find((d) => !d.accepted)?.due || ''
}

export function nextAcceptance(p: Project) {
  return (p.milestones || [])
    .filter((m) => m.result !== 'accepted')
    .sort((a, b) => nodeDate(a).localeCompare(nodeDate(b)))[0]
}
