import type { Workspace, Project, Task } from './model.ts'
import { reviewProblem, changedDecision, receipt } from './delivery.ts'
import { same } from './cloud.ts'

export const workspaceLimit = 8 * 1024 * 1024
export const format = '8'
function extendedProject(p: Project) {
  return !!(
    p.remindAfter ||
    p.advancedOn ||
    p.pinned ||
    p.handovers?.length ||
    p.milestones?.some((m) => m.versions?.length) ||
    p.returnPoint ||
    p.receipts?.length ||
    p.dueChanges?.length ||
    p.milestones?.some(
      (m) =>
        m.formal !== undefined ||
        m.rounds?.length ||
        m.result === 'conditional',
    )
  )
}
export function extendedWorkspace(w: Workspace) {
  return !!(
    Object.keys(w.knowledge || {}).length ||
    Object.keys(w.templates || {}).length ||
    Object.keys(w.operations || {}).length ||
    Object.keys(w.inbox || {}).length ||
    w.nowOnly !== undefined ||
    Object.keys(w.practice || {}).length ||
    Object.keys(w.reportDrafts || {}).length ||
    Object.keys(w.retiredWork || {}).length ||
    w.goals?.some((g) => g.achievedOn !== undefined) ||
    w.projects.some(extendedProject) ||
    w.tasks.some(extendedTask)
  )
}
function extendedTask(t: Task) {
  return !!(
    t.vaultCheck ||
    t.dependsOn?.length ||
    t.dependencyHold ||
    t.plannedEnd ||
    t.parentId ||
    t.plannedFor ||
    t.plannedTime ||
    t.scheduleHistory?.length ||
    t.workStamps ||
    t.practice ||
    t.mutedInFamily ||
    t.followingId ||
    t.scheduledDue ||
    t.skippedDates?.length
  )
}
export function legacyLoss(before: Workspace, after: Workspace) {
  return (
    !same(before.knowledge, after.knowledge) ||
    Object.keys(before.knowledge || {}).some(
      (name) => before.notes[name] !== after.notes[name],
    ) ||
    Object.values(before.knowledge || {}).some((n) =>
      n.checks?.some(
        (x) =>
          !same(
            before.tasks.find((t) => t.id === x.task),
            after.tasks.find((t) => t.id === x.task),
          ),
      ),
    ) ||
    !same(before.templates, after.templates) ||
    !same(before.operations, after.operations) ||
    !same(before.inbox, after.inbox) ||
    before.nowOnly !== after.nowOnly ||
    !same(before.practice, after.practice) ||
    before.projects.some(
      (p) =>
        extendedProject(p) &&
        !same(
          p,
          after.projects.find((x) => x.id === p.id),
        ),
    ) ||
    before.goals?.some(
      (g) =>
        g.achievedOn !== undefined &&
        !same(
          g,
          after.goals?.find((x) => x.id === g.id),
        ),
    ) ||
    before.tasks.some(
      (t) =>
        extendedTask(t) &&
        !same(
          t,
          after.tasks.find((x) => x.id === t.id),
        ),
    )
  )
}
function lostHistory(oldRows?: unknown[], rows?: unknown[]) {
  return !!oldRows?.length && !same(oldRows, rows?.slice(0, oldRows.length))
}
// Imports are validated separately. For incremental edits, retained rows may
// append new decisions but cannot silently rewrite a previous round.
export function invalidDeliveryChange(before: Workspace, after: Workspace) {
  for (const p of after.projects) {
    const prev = before.projects.find((x) => x.id === p.id)
    if (same(prev, p)) continue
    if (
      lostHistory(prev?.handovers, p.handovers) ||
      lostHistory(prev?.receipts, p.receipts) ||
      lostHistory(prev?.dueChanges, p.dueChanges)
    )
      return true
    const signed = receipt(p)
    if (signed && (signed.delivery !== p.delivery || signed.due !== p.due))
      return true
    if (
      prev?.due &&
      prev.due !== p.due &&
      (p.dueChanges?.length || 0) === (prev.dueChanges?.length || 0)
    )
      return true
    for (const node of p.milestones || []) {
      const old = prev?.milestones?.find((m) => m.id === node.id)
      if (lostHistory(old?.versions, node.versions)) return true
      if ((node.versions?.length || 0) > (old?.versions?.length || 0)) {
        if (
          old?.versions?.at(-1)?.final ||
          (prev && (prev.archived || receipt(prev)))
        )
          return true
        if (
          node.versions?.at(-1)?.final &&
          (node.result !== 'accepted' ||
            after.tasks.some(
              (t) => t.source === p.id && t.milestoneId === node.id && !t.done,
            ))
        )
          return true
      }
      if (lostHistory(old?.rounds, node.rounds)) return true
      if (!changedDecision(old, node) && old?.formal === node.formal) continue
      const round = node.rounds?.at(-1)
      if (
        reviewProblem(
          old,
          node,
          after.tasks.filter(
            (t) => t.source === p.id && t.milestoneId === node.id,
          ),
          round?.day || '',
        )
      )
        return true
      if (
        node.result !== 'pending' &&
        (node.formal || node.result === 'conditional') &&
        (!round?.day ||
          round.result !== node.result ||
          round.record !== node.record ||
          round.reviewer !== node.reviewer ||
          round.criteria !== node.criteria)
      )
        return true
    }
  }
  return false
}
export function sizeOfWorkspace(w: Workspace) {
  const bytes = new TextEncoder().encode(JSON.stringify(w)).length
  const images = (w.insights || []).reduce(
    (total, i) => total + (i.picture?.length || 0),
    0,
  )
  return { bytes, images, percent: Math.floor((100 * bytes) / workspaceLimit) }
}
