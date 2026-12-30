import type { DeliveryVersion, Project, Workspace } from './model.ts'
import { same } from './cloud.ts'
import { dateKey } from './dates.ts'
import { projectStages } from './workflow.ts'
import { receipt } from './delivery.ts'
export function changePin(
  w: Workspace,
  id: string,
  enabled: boolean,
): Workspace {
  const p = w.projects.find((p) => p.id === id && !p.archived)
  if (!p) throw Error('请先恢复项目。')
  if (
    enabled &&
    !p.pinned &&
    w.projects.filter((x) => x.pinned && !x.archived).length >= 3
  )
    throw Error('重点项目最多三个，请先取消一个。')
  return {
    ...w,
    projects: w.projects.map((x) =>
      x.id === id ? { ...x, pinned: enabled || undefined } : x,
    ),
  }
}
export function saveTemplate(
  w: Workspace,
  id: string,
  name: string,
  stages: string[],
) {
  name = name.trim()
  const list = stages.map((x) => x.trim())
  if (
    !name ||
    name.length > 60 ||
    !list.length ||
    list.length > 60 ||
    list.some((x) => !x || x.length > 120) ||
    new Set(list).size !== list.length
  )
    throw Error('请填写模板名称和 1 到 60 个不同的阶段。')
  if (
    Object.hasOwn(w.templates || {}, id) ||
    Object.values(w.templates || {}).some((t) => t.name === name)
  )
    throw Error('模板已存在，请换个名字。')
  return { ...w, templates: { ...w.templates, [id]: { name, stages: list } } }
}
export function closeStage(
  w: Workspace,
  base: Project,
  tasks: Workspace['tasks'],
  chosen: string[],
  summary: string,
  day = dateKey(),
) {
  const p = w.projects.find((x) => x.id === base.id)
  if (!p || !same(p, base) || p.archived || receipt(p))
    throw Error('项目已更新、归档或签收，请核对。')
  const stages = projectStages(p)
  const phase = stages[p.stage],
    next = stages[p.stage + 1]
  if (!next) throw Error('已是最后阶段，请检查项目交付与签收。')
  const open = w.tasks.filter(
    (t) => t.source === p.id && !t.done && t.stageId === phase.id,
  )
  if (!same(tasks, open) || chosen.some((id) => !open.some((t) => t.id === id)))
    throw Error('阶段任务已变化，请重新选择。')
  if (!summary.trim() || summary.trim().length > 1600)
    throw Error('请填写本阶段总结，最多 1600 字。')
  const record = {
    day,
    from: phase.name,
    to: next.name,
    summary: summary.trim(),
    moved: open.filter((t) => chosen.includes(t.id)).map((t) => t.title),
  }
  const updated = {
    ...p,
    stage: p.stage + 1,
    handovers: [...(p.handovers || []), record],
  }
  const moved = new Set(chosen)
  const data = {
    ...w,
    projects: w.projects.map((x) => (x === p ? updated : x)),
    tasks: w.tasks.map((t) =>
      moved.has(t.id) ? { ...t, stageId: next.id } : t,
    ),
  }
  return {
    data,
    matches: (s: Workspace) =>
      same(
        s.projects.find((x) => x.id === p.id),
        updated,
      ) &&
      chosen.every(
        (id) => s.tasks.find((t) => t.id === id)?.stageId === next.id,
      ),
  }
}
export function registerVersion(
  w: Workspace,
  original: Project,
  nodeId: string,
  v: DeliveryVersion,
) {
  const p = w.projects.find((p) => p.id === original.id)
  const m = p?.milestones?.find((m) => m.id === nodeId)
  if (!p || p.archived || !m || !same(p, original) || receipt(p))
    throw Error('请核对项目和当前交付节点。已签收或已归档的项目不可增补版本。')
  const old = m.versions || []
  if (old.at(-1)?.final) throw Error('已有定稿。')
  if (
    !v.label.trim() ||
    !v.materials.trim() ||
    !v.criteria.trim() ||
    old.length >= 100 ||
    old.some((x) => x.id === v.id || x.label === v.label.trim())
  )
    throw Error('版本号不可重复。请检查材料、验收条件和版本数量。')
  if (old.length && !v.changes.trim())
    throw Error('请说明相比上版做了哪些修改。')
  if (v.result !== 'pending' && !v.reviewer.trim())
    throw Error('请填写评审人。')
  if (v.result === 'revision' && !v.reason.trim())
    throw Error('退回时请写明原因。')
  if (
    v.final &&
    (m.result !== 'accepted' ||
      v.result !== 'accepted' ||
      w.tasks.some(
        (t) => t.source === p.id && t.milestoneId === m.id && !t.done,
      ))
  )
    throw Error('须先通过节点验收、完成必过任务且本轮通过，才能登记定稿。')
  const updated = {
    ...p,
    milestones: p.milestones!.map((x) =>
      x === m ? { ...x, versions: [...old, v] } : x,
    ),
  }
  return {
    data: { ...w, projects: w.projects.map((x) => (x === p ? updated : x)) },
    matches: (s: Workspace) =>
      same(
        s.projects.find((x) => x.id === p.id),
        updated,
      ),
  }
}
export function compareVersions(a: DeliveryVersion, b: DeliveryVersion) {
  const labels = {
    materials: '材料',
    criteria: '验收条件',
    changes: '修改说明',
    reason: '退回或评审意见',
    reviewer: '评审人',
    result: '本轮结果',
    final: '定稿',
  } as const
  return (Object.keys(labels) as (keyof typeof labels)[]).map((field) => ({
    field,
    label: labels[field],
    before: a[field],
    after: b[field],
    changed: a[field] !== b[field],
  }))
}
