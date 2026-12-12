import test from 'node:test'
import assert from 'node:assert/strict'
import {
  indexNotes,
  noteUrl,
  parseNoteUrl,
  vaultName,
  openVaultUrl,
} from '../src/domain/obsidian.ts'
import { initialWorkspace } from '../src/domain/seed.ts'
import {
  currentTopic,
  topicTasks,
  updateTopic,
  appendPlan,
  removeTopic,
} from '../src/domain/study.ts'
import { readBackup, exportBackup } from '../src/domain/backup.ts'
import { studyDraft } from '../src/features/ai/drafts.ts'
import { areaTimes } from '../src/domain/focus.ts'
import { reportText } from '../src/features/reports/reports.ts'

test('库根目录只保留库名。中文路径、空格、加号、分节与特殊字符编码可往返', () => {
  const vault = vaultName('"C:\\知识目录\\学习 库"')
  assert.equal(vault, '学习 库')
  const note = { vault, file: '课程/C++ & 100%/示例.md#重点' }
  const url = noteUrl(note)
  assert.ok(url.includes('%2B%2B%20%26%20'))
  assert.deepEqual(parseNoteUrl(url), note)
  assert.equal(openVaultUrl('My Notes'), 'obsidian://open?vault=My%20Notes')
  assert.equal(
    noteUrl({ vault: 'Demo', file: 'Study/A.md' }, 'new'),
    'obsidian://new?vault=Demo&file=Study%2FA.md',
  )
})
test('只接受指向库内笔记的打开链接，不复用粘贴的操作或额外指令', () => {
  for (const uri of [
    'https://open?vault=A&file=B',
    'obsidian://new?vault=A&file=B',
    'obsidian://open?path=D:/private.md',
    'obsidian://open?vault=A&file=B&file=C',
    'obsidian://open?vault=A&file=B&overwrite=true',
    'obsidian://open?vault=A&file=..%2FB',
    'obsidian://open?vault=A&file=.obsidian%2Fconfig.md',
    'obsidian://open?vault=A&file=C%3A%5Cfoo.md',
    'obsidian://open?vault=AA',
    'javascript:alert(1)',
  ])
    assert.equal(parseNoteUrl(uri), null, uri)
})
test('目录索引排除隐藏文件夹和附件，区分不同子目录中的同名文件', () => {
  assert.deepEqual(
    indexNotes([
      'Vault/.obsidian/cache.md',
      'Vault/.trash/test.md',
      'Vault/b/test.md',
      'Vault/a/test.md',
      'Vault/image.png',
      'Vault/a/test.md',
    ]),
    { vault: 'Vault', files: ['a/test.md', 'b/test.md'] },
  )
  assert.equal(indexNotes(['one/a.md', 'two/b.md']), null)
  assert.equal(indexNotes(['Vault/.git/README.md']), null)
})
test('课题关联兼容旧备份，恢复保留路径，报告不携带仓库信息', () => {
  const w = initialWorkspace()
  assert.equal(
    readBackup(JSON.stringify(exportBackup(w))).obsidianVault,
    undefined,
  )
  const note = { vault: 'not-for-report', file: 'private/secret.md' }
  const changed = updateTopic(w, w.topics[0].id, { obsidian: note })
  changed.obsidianVault = note.vault
  changed.studyTopic = w.topics[1].id
  const restored = readBackup(JSON.stringify(exportBackup(changed)))
  assert.deepEqual(restored.topics[0].obsidian, note)
  assert.equal(restored.studyTopic, w.topics[1].id)
  assert.equal(restored.obsidianVault, note.vault)
  assert.doesNotMatch(
    reportText(restored, 'weekly', true).body,
    /not-for-report|secret.md/,
  )
  restored.topics[0].obsidian!.file = '../a'
  assert.throws(() => readBackup(JSON.stringify(exportBackup(restored))))
})
test('工位跟随选中课题，进行中的专注优先，删除时保留任务、历史投入和原笔记', () => {
  const w = initialWorkspace()
  const [a, b] = w.topics
  w.studyTopic = b.id
  assert.equal(currentTopic(w)?.id, b.id)
  const now = +new Date(2026, 11, 12, 12)
  w.timer = { ...w.timer, phase: 'running', source: a.id, started: now }
  assert.equal(currentTopic(w)?.id, a.id)
  assert.equal(removeTopic(w, a.id), w)
  w.timer = { ...w.timer, phase: 'idle', started: null }
  w.sessions = [{ source: a.id, start: now - 60000, end: now, round: false }]
  const removed = removeTopic(w, a.id)
  assert.equal(removed.notes, w.notes)
  assert.ok(removed.tasks.some((t) => t.source === 'study'))
  assert.equal(removed.timer.source, 'study')
  assert.deepEqual(areaTimes(w, true, now), areaTimes(removed, true, now))
})
test('学习计划校验日期、跳过重复待办和等待事项，确认后创建学习任务', () => {
  const w = initialWorkspace(),
    id = w.topics[0].id
  const steps = studyDraft(
    '{"steps":[{"title":"阅读","due":"2026-12-20"},{"title":"阅读"},{"title":"复习"}]}',
  )
  assert.throws(() =>
    studyDraft('{"steps":[{"title":"阅读","due":"2026-02-30"}]}'),
  )
  const original = w.tasks.length
  const data = appendPlan(w, id, steps)
  assert.equal(data.tasks.length, original + 2)
  assert.equal(data.tasks.at(-1)?.area, 'study')
  assert.equal(data.tasks.at(-1)?.source, id)
  data.tasks.forEach((t) => {
    if (t.title !== '复习') t.status = 'waiting'
  })
  assert.equal(topicTasks(data, id).next?.title, '复习')
})
