import { z } from 'zod'
import type { Workspace } from './model.ts'
import { workspaceSchema } from './backup.ts'

export interface Snapshot {
  revision: number
  data: Workspace
}
const lists = ['tasks', 'goals', 'projects', 'topics', 'insights'] as const
const maps = [
  'knowledge',
  'templates',
  'operations',
  'inbox',
  'practice',
  'notes',
  'reports',
  'reportDrafts',
  'retiredWork',
  'reviews',
  'drafts',
  'noteLinks',
] as const
const other = [
  'timer',
  'sessions',
  'dark',
  'seedDay',
  'studyTopic',
  'obsidianVault',
  'nowOnly',
  'shirt',
] as const
type List = (typeof lists)[number]
type Dict = (typeof maps)[number]
const key = z
  .string()
  .min(1)
  .refine((k) => !(k in Object.prototype))
export const mutation = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('row'),
    field: z.enum(lists),
    id: key,
    value: z.record(z.string(), z.unknown()).nullable(),
  }),
  z.object({
    type: z.literal('map'),
    field: z.enum(maps),
    id: key,
    value: z.union([z.string(), z.record(z.string(), z.unknown()), z.null()]),
  }),
  z.object({ type: z.literal('field'), field: z.enum(other), value: z.json() }),
])
export type Change = z.infer<typeof mutation>
export const commitSchema = z
  .object({
    revision: z.int().nonnegative(),
    operation: z.uuid(),
    patch: z.array(mutation).max(50000).optional(),
    restore: workspaceSchema.optional(),
  })
  .refine((x) => !!x.patch !== !!x.restore)

export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (
    !a ||
    !b ||
    typeof a !== 'object' ||
    typeof b !== 'object' ||
    Array.isArray(a) !== Array.isArray(b)
  )
    return false
  const left = a as Record<string, unknown>,
    right = b as Record<string, unknown>
  const keys = Object.keys(left).filter((k) => left[k] !== undefined)
  return (
    keys.length ===
      Object.keys(right).filter((k) => right[k] !== undefined).length &&
    keys.every((k) => Object.hasOwn(right, k) && same(left[k], right[k]))
  )
}

export function changes(base: Workspace, next: Workspace): Change[] {
  const result: Change[] = []
  for (const field of lists) {
    if (base[field] === next[field]) continue
    const before = new Map<string, unknown>(
      (base[field] || []).map((it) => [it.id, it]),
    )
    for (const item of next[field] || []) {
      if (!same(before.get(item.id), item))
        result.push({ type: 'row', field, id: item.id, value: { ...item } })
      before.delete(item.id)
    }
    for (const id of before.keys())
      result.push({ type: 'row', field, id, value: null })
  }
  for (const field of maps) {
    if (base[field] === next[field]) continue
    for (const id of new Set([
      ...Object.keys(base[field] || {}),
      ...Object.keys(next[field] || {}),
    ])) {
      const value = next[field]?.[id] ?? null
      if (!same(base[field]?.[id], next[field]?.[id]))
        result.push({
          type: 'map',
          field,
          id,
          value: typeof value === 'object' && value ? { ...value } : value,
        })
    }
  }
  for (const field of other) {
    if (!same(base[field], next[field]))
      result.push({
        type: 'field',
        field,
        value: JSON.parse(JSON.stringify(next[field] ?? null)),
      })
  }
  return result
}

export function applyChanges(base: Workspace, patch: Change[]): Workspace {
  const out: Record<string, unknown> = { ...base }
  const rows = new Map<List, Map<string, unknown>>()
  const copied = new Set<Dict>()
  for (const change of patch) {
    if (change.type === 'row') {
      const { field, id, value } = change
      if (!rows.has(field))
        rows.set(
          field,
          new Map<string, unknown>(
            (base[field] || []).map((it) => [it.id, it]),
          ),
        )
      const list = rows.get(field)!
      if (value === null) list.delete(id)
      else {
        if (id !== value.id) throw Error('记录编号不一致')
        list.set(id, value)
      }
    } else if (change.type === 'map') {
      const { field, id, value } = change
      if (!copied.has(field)) {
        out[field] = { ...base[field] }
        copied.add(field)
      }
      const dict = out[field] as Record<string, unknown>
      if (value === null) delete dict[id]
      else dict[id] = value
    } else if (change.value === null) delete out[change.field]
    else out[change.field] = change.value
  }
  for (const [field, items] of rows) out[field] = Array.from(items.values())
  return workspaceSchema.parse(out)
}

function ref(c: Change) {
  return c.type === 'field' ? c.field : c.field + '/' + c.id
}
// A recurring task and its successor, or a project removal and its tasks,
// must never be merged independently when their parent changed elsewhere.
export function merge(
  base: Workspace,
  mine: Workspace,
  remote: Workspace,
): Workspace | null {
  const local = changes(base, mine),
    other = changes(base, remote)
  if (local.length && other.length && same(mine, remote)) return mine
  const lookup = new Map(other.map((c) => [ref(c), c]))
  // A note linked concurrently to a deleted or reassigned task needs review.
  for (const [links, rows] of [
    [local, other],
    [other, local],
  ]) {
    for (const c of links) {
      if (c.type !== 'map' || (c.field !== 'knowledge' && c.field !== 'notes'))
        continue
      if (
        c.field === 'knowledge' &&
        rows.some(
          (o) =>
            o.type === 'map' &&
            (o.field === 'notes' || o.field === 'noteLinks') &&
            o.id === c.id,
        )
      )
        return null
      const tasks = new Set(
        mine.knowledge?.[c.id]?.checks?.map((row) => row.task) || [],
      )
      for (const r of remote.knowledge?.[c.id]?.checks || []) tasks.add(r.task)
      if (
        rows.some(
          (o) => o.type === 'row' && o.field === 'tasks' && tasks.has(o.id),
        )
      )
        return null
    }
    // A new insight may be associated with a task that was concurrently moved or removed.
    for (const c of links) {
      if (c.type !== 'row' || c.field !== 'insights' || !c.value?.taskId)
        continue
      const { taskId, projectId } = c.value
      if (
        rows.some(
          (row) =>
            row.type === 'row' &&
            row.field === 'tasks' &&
            row.id === taskId &&
            (!row.value || (projectId && row.value.source !== projectId)),
        )
      )
        return null
    }
    const byTask = new Map(
      links.flatMap((c) =>
        c.type === 'map' &&
        c.field === 'noteLinks' &&
        c.value &&
        typeof c.value === 'object' &&
        typeof c.value.taskId === 'string'
          ? [[c.value.taskId, c.value.projectId] as const]
          : [],
      ),
    )
    if (
      byTask.size &&
      rows.some(
        (c) =>
          c.type === 'row' &&
          c.field === 'tasks' &&
          byTask.has(c.id) &&
          (!c.value || c.value.source !== byTask.get(c.id)),
      )
    )
      return null
  }
  const structural = (cs: Change[]) =>
    cs.some(
      (c) =>
        (c.type === 'row' &&
          (c.field === 'projects' ||
            c.field === 'topics' ||
            c.field === 'goals')) ||
        (c.type === 'field' && (c.field === 'timer' || c.field === 'sessions')),
    )
  if (local.length && other.length && (structural(local) || structural(other)))
    return same(mine, remote) ? mine : null
  for (const c of local) {
    const theirs = lookup.get(ref(c))
    if (
      theirs &&
      (!same(theirs, c) ||
        // A single capture can only be converted once, even if both clients removed it.
        (c.type === 'map' && c.field === 'inbox' && c.value === null) ||
        (c.type === 'row' &&
          c.field === 'tasks' &&
          !!base.tasks.find((t) => t.id === c.id)?.repeat))
    )
      return same(mine, remote) ? mine : null
  }
  try {
    return applyChanges(remote, local)
  } catch {
    return null
  }
}
