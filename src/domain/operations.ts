import type { Operation } from './operation.ts'
import type { Workspace, Task, Project } from './model.ts'
import { redactWork } from './workCapture.ts'
import { projectStages } from './workflow.ts'
import { same } from './cloud.ts'
import type { Assistant } from './agent.ts'

type Change = Operation['changes'][number]
const clip = (input?: string | number) =>
  input === undefined ? '' : redactWork(String(input)).slice(0, 220)
function projectFields(p: Project) {
  const list: Record<string, [string, string]> = {
    name: ['项目', p.name],
    progress: ['进度', p.progress + '%'],
    block: ['阻塞', p.block],
    stop: ['进展', p.returnPoint?.text || ''],
    next: ['下次先做', p.returnPoint?.next || ''],
    due: ['交付日', p.due],
    stage: ['当前阶段', p.stages[p.stage] || ''],
  }
  for (const { id, name } of projectStages(p)) {
    const dates = p.stagePlans?.[id]
    list['plan:' + id] = [
      '排期 · ' + name,
      dates ? dates.start + ' ～ ' + dates.end : '',
    ]
  }
  for (const m of p.milestones || [])
    list['node:' + m.id] = ['节点 · ' + m.title, m.due]
  return list
}
function taskFields(t: Task): Record<string, [string, string]> {
  return {
    title: ['标题', t.title],
    state: [
      '状态',
      t.done
        ? '完成'
        : { doing: '进行中', todo: '待处理', waiting: '等待' }[t.status],
    ],
    due: ['截止', t.due],
    plannedFor: [
      '计划',
      [t.plannedFor, t.plannedTime].filter(Boolean).join(' '),
    ],
    priority: ['优先级', { high: '高', medium: '中', low: '低' }[t.priority]],
    estimate: ['预估', t.estimateMinutes ? t.estimateMinutes + ' 分钟' : ''],
    log: ['最近进展', t.workLog?.at(-1)?.text || ''],
    day: ['完成日期', t.completedOn || ''],
  }
}
function snapshot(
  w: Workspace,
  type: Change['type'],
  id: string,
): Record<string, [string, string]> | undefined {
  if (type === 'project') {
    const p = w.projects.find((p) => p.id === id)
    return p && projectFields(p)
  }
  if (type === 'task') {
    const t = w.tasks.find((t) => t.id === id && t.area === 'work')
    return t && taskFields(t)
  }
  const t = w.tasks.find((t) => t.id === w.timer.taskId && t.area === 'work')
  return t && w.timer.taskId === id
    ? {
        phase: [
          '专注',
          (
            {
              running: '进行中',
              paused: '已暂停',
              idle: '未开始',
              done: '已结束',
            } as Record<string, string>
          )[w.timer.phase] || '结束',
        ],
        minutes: ['时长', w.timer.minutes + ' 分钟'],
      }
    : undefined
}
export function currentValues(w: Workspace, change: Change) {
  const latest = snapshot(w, change.type, change.key)
  return latest ? change.fields.map((f) => clip(latest[f.field]?.[1])) : null
}
export function withOperation(
  w: Workspace,
  data: Workspace,
  client: Assistant | 'model',
  id: string,
  heading: string,
  at: number,
): Workspace {
  if (Object.hasOwn(w.operations || {}, id))
    throw Error('此建议已执行，请先核对操作记录。')
  const changes: Change[] = []
  function record(type: Change['type'], key: string, title: string) {
    const before = snapshot(w, type, key),
      after = snapshot(data, type, key)
    if (!after) return
    const fields = Object.entries(after).flatMap(([field, [label, raw]]) => {
      const v = before?.[field]?.[1] || ''
      if (raw === v) return []
      return [{ field, label: clip(label), from: clip(v), to: clip(raw) }]
    })
    if (fields.length > 80 || fields.some((f) => f.field.length > 200))
      throw Error('单次变更项目太多，请分批操作。')
    if (fields.length) changes.push({ key, type, title: clip(title), fields })
  }
  const tasks = new Map(w.tasks.map((t) => [t.id, t]))
  for (const t of data.tasks)
    if (!same(tasks.get(t.id), t) && t.area === 'work')
      record('task', t.id, t.title)
  for (const p of data.projects)
    if (
      !same(
        w.projects.find((x) => x.id === p.id),
        p,
      )
    )
      record('project', p.id, p.name)
  if (!same(w.timer, data.timer) && data.timer.taskId)
    record(
      'clock',
      data.timer.taskId,
      data.tasks.find((t) => t.id === data.timer.taskId)?.title || '专注',
    )
  if (changes.length > 100) throw Error('单次变更太多，请分批操作。')
  const entry = { client, heading: clip(heading), at, changes }
  const keep: Record<string, Operation> = { [id]: entry }
  let bytes = new TextEncoder().encode(JSON.stringify(entry)).length
  for (const [k, row] of Object.entries(w.operations || {})
    .sort((a, b) => b[1].at - a[1].at)
    .slice(0, 119)) {
    bytes += new TextEncoder().encode(JSON.stringify(row)).length
    if (bytes > 384 * 1024) break
    keep[k] = row
  }
  return { ...data, operations: keep }
}
