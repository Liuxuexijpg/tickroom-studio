import { test } from 'node:test'
import assert from 'node:assert/strict'
import { blankWorkspace, initialWorkspace } from '../src/domain/seed.ts'
import type { Workspace } from '../src/domain/model.ts'
import { deliveryExample } from '../src/domain/deliveryExample.ts'
import {
  workspaceSchema,
  exportBackup,
  readBackup,
} from '../src/domain/backup.ts'
import { changes, applyChanges, merge } from '../src/domain/cloud.ts'
import { legacyLoss } from '../src/domain/compatibility.ts'
import {
  checkAt,
  checkLines,
  markText,
  vaultLines,
} from '../src/domain/checkLines.ts'
import {
  attachRef,
  bindCheck,
  editNote,
  insertTask,
  modifyRecord,
  nextNoteName,
  noteBody,
  projectCheckmarks,
  recoverTrash,
  referenceIndex,
  referringNotes,
  refKey,
  restoreRevision,
  saveRevision,
  setFromCheck,
  trashNote,
} from '../src/domain/knowledge.ts'

const name = '项目现场',
  title = '核对上线清单',
  id = 'plan'
const body =
  noteBody(name, 'meeting') + '\n- [ ] ' + title + '  \n- [ ] 保留手写内容\n'
const p = initialWorkspace().projects[0]
const base: Workspace = {
  ...blankWorkspace(),
  projects: [p],
  notes: { [name]: body },
}
const w = bindCheck(base, name, title, id, p.id)
const checked = body.replace('- [ ] ' + title, '- [x] ' + title)
const now = +new Date('2026-12-29T14:00:00')
test('只选择可见、唯一的 Markdown 待办，保留 BOM、换行、数字列表及中文标点', () => {
  const fence = String.fromCharCode(96).repeat(3)
  const text = [
    '\uFEFF---',
    '- [ ] 元数据',
    '---',
    '🍎标题',
    '<!--',
    '- [ ] 注释',
    '-->',
    '%%',
    '- [ ] 隐藏',
    '%%',
    '<pre>',
    '- [x] 示例',
    '</pre>',
    fence + 'md',
    '- [ ] 代码',
    fence,
    '~~~',
    '- [x] 示例',
    '~~~',
    '    - [x] 缩进代码',
    '+ [X] 同名',
    '* [ ] 同名',
    '  12) [ ] 备考 · 高项  ',
    '- [ ] ' + 'a'.repeat(161),
    '- [/] 非标准',
    '- [ ] 隐藏行 %%注释%%',
  ].join('\r\n')
  const rows = checkLines(text)
  assert.deepEqual(
    rows.map((x) => x.unique),
    [false, false, true],
  )
  assert.equal(checkAt(text, '同名'), undefined)
  assert.equal(
    markText(text, rows[2].offset, true),
    text.replace('[ ] 备考', '[x] 备考'),
  )
  assert.equal(rows[0].done, true)
  assert.throws(() => markText(text, 0, true))
  const managed = '- [ ] 随手记\n<!-- tickroom:v1 example -->\n- [ ] 手动增加'
  assert.deepEqual(
    vaultLines(managed).map((x) => x.title),
    ['手动增加'],
  )
})
test('多处可关联同一条任务，编辑或还原正文不擅自新建、多次勾选及删除任务', () => {
  const alt = '学习清单'
  const altText = '1. [X] 另一个标题'
  const double = bindCheck(
    { ...w, notes: { ...w.notes, [alt]: altText } },
    alt,
    '另一个标题',
    id,
    p.id,
    true,
  )
  assert.equal(double.notes[alt], '1. [ ] 另一个标题')
  const done = projectCheckmarks(editNote(double, name, checked, now, true))
  assert.equal(done.tasks.length, 1)
  assert.equal(done.tasks[0].done, true)
  assert.equal(done.notes[alt], altText.replace('X', 'x'))
  assert.equal(done.tasks[0].completedOn, '2026-12-29')
  assert.equal(done.knowledge?.[name].versions?.at(-1)?.body, body)
  assert.equal(projectCheckmarks(done), done)
  const opened = projectCheckmarks(setFromCheck(done, id, false))
  assert.equal(opened.notes[name], body)
  const missing = editNote(
    opened,
    name,
    checked.replace(title, title + ' 已改名'),
  )
  assert.equal(missing.tasks[0].done, false)
  const dup = editNote(opened, name, checked + '- [ ] ' + title)
  assert.equal(dup.tasks[0].done, false)
  assert.equal(editNote(opened, name, '').tasks[0].id, id)
  assert.throws(() => bindCheck(opened, name, title, 'extra', p.id))
  assert.throws(() =>
    bindCheck(
      { ...base, tasks: [{ ...w.tasks[0], repeat: 'daily' }] },
      name,
      title,
      id,
      p.id,
      true,
    ),
  )
  const blocked = {
    ...w,
    tasks: [
      { ...w.tasks[0], dependsOn: ['first'] },
      insertTask(w, p.id, 'first', '前置条件', false),
    ],
  }
  assert.throws(() => editNote(blocked, name, checked), /前置/)
  assert.throws(() =>
    setFromCheck({ ...w, projects: [{ ...p, archived: true }] }, id, true),
  )
})
test('版本恢复再保存当前稿，回收与还原同时处理项目和学习课题引用，不覆盖同名笔记', () => {
  const book: Workspace = {
    ...w,
    topics: [
      { id: 'learn', name: '项目学习', color: '#0011ee', notes: [name] },
    ],
    noteLinks: { [name]: { projectId: p.id, taskId: id } },
  }
  const revised = editNote(book, name, '正文二', now, true)
  const restored = restoreRevision(revised, name, body, '正文二')
  assert.equal(restored.notes[name], body)
  assert.equal(restored.knowledge?.[name]?.versions?.at(-1)?.body, '正文二')
  assert.throws(() => restoreRevision(revised, name, body, '其他设备的新内容'))
  const away = trashNote(restored, name, body, now)
  assert.equal(away.topics[0].notes.length, 0)
  assert.equal(away.notes[name], undefined)
  assert.equal(away.noteLinks?.[name], undefined)
  assert.equal(nextNoteName(away, name), name + ' (2)')
  assert.equal(nextNoteName(book, name), name + ' (2)')
  assert.equal(nextNoteName(book, name, body), name)
  assert.throws(() =>
    recoverTrash({ ...away, notes: { [name]: '不能覆盖' } }, name, now),
  )
  assert.throws(() => recoverTrash(away, name, now + 1, true))
  const live = recoverTrash(
    readBackup(JSON.stringify(exportBackup(away))),
    name,
    now,
  )
  assert.equal(live.noteLinks?.[name].taskId, id)
  assert.deepEqual(live.topics[0].notes, [name])
  assert.equal(live.knowledge?.[name].checks?.[0].task, id)
  assert.equal(live.notes[name], body)
  const removed = recoverTrash(away, name, now, true)
  assert.equal(removed.knowledge?.[name], undefined)
  assert.deepEqual(removed.tasks, w.tasks)
  assert.throws(() => modifyRecord(removed, name, () => ({})))
})
test('历史有分篇和总量上限，清理不会移除回收站里的正文', () => {
  let current: Workspace = w
  for (let i = 1; i <= 32; i++)
    current = editNote(current, name, '第' + i + '稿', now + i, true)
  assert.equal(current.knowledge?.[name].versions?.length, 20)
  current = trashNote(current, name, current.notes[name], now)
  for (let i = 1; i <= 6; i++)
    current = saveRevision(
      {
        ...current,
        notes: { ...current.notes, ['篇' + i]: 'x'.repeat(170000) },
      },
      '篇' + i,
      'manual',
      now + i + 100,
    )
  assert.ok(
    Object.values(current.knowledge || {})
      .flatMap((r) => r.versions || [])
      .reduce((sum, v) => sum + v.body.length, 0) <= 480000,
  )
  assert.equal(current.knowledge?.[name].deleted?.body, '第32稿')
  assert.throws(() =>
    saveRevision(
      { ...current, notes: { ...current.notes, 大: '字'.repeat(220001) } },
      '大',
    ),
  )
})
test('项目、阶段、验收节点、交付版本和任务均可反查，任务移动后按稳定编号定位', () => {
  let book = deliveryExample()
  book.notes[name] = body
  const targets = referenceIndex(book)
  for (const type of ['project', 'stage', 'node', 'version', 'task']) {
    const ref = targets.find((x) => x.ref.type === type)!.ref
    book = attachRef(attachRef(book, name, ref), name, ref)
  }
  assert.equal(book.knowledge?.[name].refs?.length, 5)
  assert.ok(referringNotes(book, book.projects[0].id).includes(name))
  const task = targets.find((x) => x.ref.type === 'task')!.ref
  assert.ok(referringNotes(book, task.project!, task.item).includes(name))
  assert.equal(refKey(task), refKey({ ...task, project: 'other' }))
  assert.ok(workspaceSchema.safeParse(book).success)
})
test('知识库以增量同步，跨设备同时改勾选和正文须核对，独立笔记可合并', () => {
  const patched = applyChanges(base, changes(base, w))
  assert.deepEqual(patched.knowledge, w.knowledge)
  assert.equal(legacyLoss(w, base), true)
  const written = editNote(w, name, body + '补充', now, true)
  const other = projectCheckmarks(setFromCheck(w, id, true))
  assert.equal(merge(w, written, other), null)
  assert.equal(merge(w, written, written), written)
  const independent = { ...w, notes: { ...w.notes, 其他: '读书' } }
  assert.deepEqual(merge(w, written, independent)?.notes, {
    ...written.notes,
    其他: '读书',
  })
  const deleted = trashNote(w, name, body, now)
  assert.equal(merge(w, deleted, written), null)
  const binding = {
    file: '学习/复盘.md',
    title,
    key: crypto.randomUUID(),
    synced: false,
  }
  const linked = { ...w, tasks: [{ ...w.tasks[0], vaultCheck: binding }] }
  assert.ok(workspaceSchema.safeParse(linked).success)
  assert.ok(
    !workspaceSchema.safeParse({
      ...linked,
      tasks: [...linked.tasks, { ...linked.tasks[0], id: 'duplicate' }],
    }).success,
  )
  assert.ok(
    !workspaceSchema.safeParse({
      ...linked,
      tasks: [
        { ...linked.tasks[0], vaultCheck: { ...binding, file: '../其他.md' } },
      ],
    }).success,
  )
})
