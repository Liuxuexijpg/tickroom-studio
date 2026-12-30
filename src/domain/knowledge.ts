import type { Workspace, Task, NoteLink } from './model.ts'
import type { NoteRecord, Reference, Revision } from './knowledgeSchema.ts'
import { checkLines, checkAt, markText, checkLabel } from './checkLines.ts'
import { canComplete } from './dependencies.ts'
import { replaceTask } from './taskList.ts'
import { dateKey } from './dates.ts'
import { projectStages } from './workflow.ts'

const tag = {
  project: '项目',
  stage: '阶段',
  node: '节点',
  task: '任务',
  version: '版本',
}
export const templates = {
  blank: { title: '空白', text: '' },
  meeting: {
    title: '会议纪要',
    text: '## 参会与议题\n\n## 已确认的结论\n\n## 行动项\n- [ ] \n\n## 待确认\n',
  },
  work: {
    title: '工作记录',
    text: '## 今天推进了什么\n\n## 证据与结果\n\n## 卡在哪里\n\n## 下次先做\n- [ ] \n',
  },
  lab: {
    title: '实验记录',
    text: '## 假设\n\n## 环境与数据\n\n## 操作步骤\n\n## 结果与解释\n\n## 验证下一步\n- [ ] \n',
  },
  study: {
    title: '学习笔记',
    text: '## 我想弄懂的问题\n\n## 不看资料，我记得\n\n## 逻辑关系与例子\n\n## 容易混淆的地方\n\n## 下次用一道题检验\n- [ ] \n',
  },
}
export type Template = keyof typeof templates
export function noteBody(name: string, choice: Template, today = dateKey()) {
  const sample = templates[choice]?.text || ''
  return '# ' + name + '\n' + (sample ? '\n' + today + '\n\n' + sample : '')
}
// Generated notes never replace hand edits or a copy awaiting restoration.
export function nextNoteName(w: Workspace, base: string, body?: string) {
  let name = base,
    n = 1
  while (
    w.knowledge?.[name]?.deleted ||
    (Object.hasOwn(w.notes, name) && w.notes[name] !== body)
  )
    name = base + ' (' + ++n + ')'
  return name
}
export function refKey(r: Reference) {
  return JSON.stringify([
    r.type,
    r.type === 'task' ? '' : r.project || '',
    r.node || '',
    r.item,
  ])
}
export function referenceIndex(w: Workspace) {
  const items: {
    ref: Reference
    label: string
    context: string
    tag: string
  }[] = []
  const add = (ref: Reference, label: string, context = '') =>
    items.push({ ref, label, context, tag: tag[ref.type] })
  for (const p of w.projects) {
    const project = p.id
    add(
      { type: 'project', project, item: p.id },
      p.name,
      p.archived ? '已归档' : '',
    )
    for (const x of projectStages(p))
      add({ type: 'stage', project, item: x.id }, x.name, p.name)
    for (const m of p.milestones || []) {
      add({ type: 'node', project, item: m.id }, m.title, p.name)
      for (const v of m.versions || [])
        add(
          { type: 'version', project, node: m.id, item: v.id },
          v.label,
          p.name + ' / ' + m.title,
        )
    }
  }
  const byProject = new Map(w.projects.map((p) => [p.id, p.name]))
  for (const t of w.tasks) {
    const project = byProject.has(t.source) ? t.source : undefined
    add(
      { type: 'task', item: t.id, project },
      t.title,
      (byProject.get(t.source) ||
        w.topics.find((x) => x.id === t.source)?.name ||
        { work: '工作', life: '生活', study: '学习' }[t.area]) +
        (t.done ? ' · 已完成' : ''),
    )
  }
  return items
}
export function referringNotes(w: Workspace, project: string, task?: string) {
  const tasks = new Map(w.tasks.map((t) => [t.id, t.source]))
  const relevant = (id: string) =>
    task ? id === task : tasks.get(id) === project
  return Object.keys(w.notes).filter((name) => {
    const link = w.noteLinks?.[name]
    const more = w.knowledge?.[name]
    return (
      (link && link.projectId === project && (!task || link.taskId === task)) ||
      more?.refs?.some((r) =>
        r.type === 'task' ? relevant(r.item) : !task && r.project === project,
      ) ||
      more?.checks?.some((row) => relevant(row.task))
    )
  })
}
export function modifyRecord(
  w: Workspace,
  name: string,
  update: (prev: NoteRecord) => NoteRecord,
): Workspace {
  if (!Object.hasOwn(w.notes, name)) throw Error('这篇笔记已变更，请重新打开。')
  return {
    ...w,
    knowledge: { ...w.knowledge, [name]: update(w.knowledge?.[name] || {}) },
  }
}
export function attachRef(w: Workspace, name: string, ref: Reference) {
  const key = refKey(ref)
  if (!referenceIndex(w).some((x) => refKey(x.ref) === key))
    throw Error('这个目标已经变化。')
  return modifyRecord(w, name, (prev) => {
    const refs = prev.refs || []
    if (refs.some((x) => refKey(x) === key)) return prev
    if (refs.length >= 80) throw Error('一篇笔记最多可关联 80 个对象。')
    return { ...prev, refs: [...refs, ref] }
  })
}
export function insertTask(
  w: Workspace,
  source: string,
  id: string,
  title: string,
  done: boolean,
): Task {
  const p = w.projects.find((p) => p.id === source && !p.archived)
  const area =
    source === 'life'
      ? 'life'
      : source === 'study' || w.topics.some((t) => t.id === source)
        ? 'study'
        : 'work'
  if (
    (!p && area === 'work' && source !== 'work') ||
    !checkLabel.safeParse(title).success ||
    w.tasks.some((t) => t.id === id)
  )
    throw Error('请重新核对任务名称和所属项目。')
  return {
    id,
    title,
    area,
    source,
    stageId: p ? projectStages(p)[p.stage]?.id : undefined,
    priority: 'medium',
    status: 'todo',
    done,
    completedOn: done ? dateKey() : undefined,
    due: '',
  }
}
export function bindCheck(
  w: Workspace,
  name: string,
  title: string,
  taskId: string,
  source: string,
  existing = false,
): Workspace {
  const line = checkAt(w.notes[name] || '', title)
  const checks = w.knowledge?.[name]?.checks || []
  if (
    !line ||
    checks.some((c) => c.title === title || c.task === taskId) ||
    checks.length >= 100
  )
    throw Error('请检查待办是否有重名、已关联或超过 100 项。')
  const task = existing
    ? w.tasks.find((t) => t.id === taskId)
    : insertTask(w, source, taskId, title, line.done)
  if (
    !task ||
    task.repeat ||
    w.projects.some((p) => p.archived && p.id === task.source)
  )
    throw Error('请选择在办项目中的单次任务。')
  const linked = modifyRecord(w, name, (prev) => ({
    ...prev,
    checks: [...checks, { title, task: task.id }],
  }))
  return projectCheckmarks({
    ...linked,
    tasks: existing ? w.tasks : [...w.tasks, task],
  })
}
export function setFromCheck(
  w: Workspace,
  id: string,
  done: boolean,
  now = Date.now(),
) {
  const task = w.tasks.find((t) => t.id === id)
  if (
    !task ||
    task.repeat ||
    w.projects.some((p) => p.id === task.source && p.archived)
  )
    throw Error('该任务已移除、归档或设为重复。请先核对关联。')
  if (task.done === done) return w
  if (done && !canComplete(w, task)) throw Error('尚有前置任务，请先处理依赖。')
  return replaceTask(
    w,
    { ...task, done, completedOn: done ? dateKey(new Date(now)) : undefined },
    now,
  )
}
// Explicit checkbox interactions mirror to tasks. Editing ordinary words, moving a
// line or pasting a template must not silently change a task or create a new one.
export function editNote(
  w: Workspace,
  name: string,
  body: string,
  now = Date.now(),
  start = false,
): Workspace {
  const before = w.notes[name]
  if (before === undefined || before === body) return w
  let next = w
  const checks = w.knowledge?.[name]?.checks
  if (checks?.length) {
    const map = (text: string) =>
      new Map(
        checkLines(text)
          .filter((x) => x.unique)
          .map((x) => [x.title, x.done]),
      )
    const old = map(before),
      fresh = map(body)
    for (const c of checks) {
      if (
        !old.has(c.title) ||
        !fresh.has(c.title) ||
        old.get(c.title) === fresh.get(c.title)
      )
        continue
      if (w.tasks.some((t) => t.id === c.task))
        next = setFromCheck(next, c.task, fresh.get(c.title)!, now)
    }
  }
  if (
    start ||
    now - (w.knowledge?.[name]?.versions?.at(-1)?.at || 0) >= 300000
  ) {
    next = saveRevision(next, name, 'edit', now)
  }
  return { ...next, notes: { ...next.notes, [name]: body } }
}
// Mirror the note only when the checkbox still identifies one unambiguous
// item. A changed or missing label remains visible for manual correction.
export function projectCheckmarks(w: Workspace, now = Date.now()): Workspace {
  if (!w.knowledge || !Object.values(w.knowledge).some((r) => r.checks?.length))
    return w
  const tasks = new Map(w.tasks.map((t) => [t.id, t]))
  let next = w
  for (const [name, rec] of Object.entries(w.knowledge)) {
    let text = w.notes[name]
    if (!rec.checks?.length || !text || rec.deleted) continue
    const map = new Map(
      checkLines(text)
        .filter((x) => x.unique)
        .map((x) => [x.title, x]),
    )
    for (const link of rec.checks) {
      const task = tasks.get(link.task),
        line = map.get(link.title)
      if (task && !task.repeat && line && task.done !== line.done)
        text = markText(text, line.offset, task.done)
    }
    if (text === w.notes[name]) continue
    next = saveRevision(next, name, 'check', now)
    next = { ...next, notes: { ...next.notes, [name]: text } }
  }
  return next
}
export function saveRevision(
  w: Workspace,
  name: string,
  action: Revision['action'] = 'manual',
  at = Date.now(),
) {
  const body = w.notes[name]
  if (
    body === undefined ||
    w.knowledge?.[name]?.versions?.at(-1)?.body === body
  )
    return w
  if (body.length > 220000) {
    if (action === 'manual' || action === 'recover')
      throw Error('这篇笔记较大，请先导出 Markdown 备份。')
    return w
  }
  const next = modifyRecord(w, name, (prev) => ({
    ...prev,
    versions: [...(prev.versions || []), { action, body, at }].slice(-20),
  }))
  const book = { ...next.knowledge }
  const items = Object.entries(book)
    .flatMap(([key, record]) =>
      (record.versions || []).map((v) => ({ key, v })),
    )
    .sort((a, b) => a.v.at - b.v.at)
  // About 1.5 MB worst-case in the shared workspace. Never evict the only
  // copy of a deleted note to free history.
  let count = items.reduce((s, { v }) => s + v.body.length + 50, 0)
  for (const { key, v } of items) {
    if (count <= 480000) break
    count -= v.body.length + 50
    book[key] = {
      ...book[key],
      versions: book[key].versions?.filter((row) => row !== v),
    }
  }
  return { ...next, knowledge: book }
}
export function restoreRevision(
  w: Workspace,
  name: string,
  body: string,
  expected: string,
) {
  if (
    w.notes[name] !== expected ||
    !w.knowledge?.[name]?.versions?.some((v) => v.body === body)
  )
    throw Error('正文或历史已变化，请重新选择版本。')
  const next = saveRevision(w, name, 'recover')
  return projectCheckmarks({ ...next, notes: { ...next.notes, [name]: body } })
}
export function trashNote(
  w: Workspace,
  name: string,
  expected: string,
  at = Date.now(),
): Workspace {
  if (w.notes[name] !== expected || w.knowledge?.[name]?.deleted)
    throw Error('笔记已变化，请重新打开。')
  const notes = { ...w.notes },
    links = { ...w.noteLinks }
  const deleted = {
    at,
    body: expected,
    link: links[name],
    topics: w.topics.filter((t) => t.notes.includes(name)).map((t) => t.id),
  }
  delete notes[name]
  delete links[name]
  const topics = w.topics.map((t) =>
    t.notes.includes(name)
      ? { ...t, notes: t.notes.filter((n) => n !== name) }
      : t,
  )
  return {
    ...w,
    notes,
    topics,
    noteLinks: links,
    knowledge: { ...w.knowledge, [name]: { ...w.knowledge?.[name], deleted } },
  }
}
export function recoverTrash(
  w: Workspace,
  name: string,
  at: number,
  purge = false,
): Workspace {
  const record = w.knowledge?.[name]
  const gone = record?.deleted
  if (!gone || gone.at !== at) throw Error('回收站已变化。')
  const knowledge = { ...w.knowledge }
  delete knowledge[name]
  if (purge) return { ...w, knowledge }
  if (Object.hasOwn(w.notes, name))
    throw Error('已有同名笔记，请核对后再恢复。')
  knowledge[name] = { ...record, deleted: undefined }
  const topics = w.topics.map((t) =>
    gone.topics.includes(t.id) && !t.notes.includes(name)
      ? { ...t, notes: [...t.notes, name] }
      : t,
  )
  const link: NoteLink | undefined =
    gone.link && w.projects.some((p) => p.id === gone.link?.projectId)
      ? {
          projectId: gone.link.projectId,
          taskId: w.tasks.some(
            (t) =>
              t.id === gone.link?.taskId && t.source === gone.link.projectId,
          )
            ? gone.link.taskId
            : undefined,
        }
      : undefined
  return projectCheckmarks({
    ...w,
    knowledge,
    topics,
    notes: { ...w.notes, [name]: gone.body },
    noteLinks: link ? { ...w.noteLinks, [name]: link } : w.noteLinks,
  })
}
