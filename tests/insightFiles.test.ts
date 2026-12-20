import test from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdtemp,
  readFile,
  writeFile,
  readdir,
  lstat,
  rm,
  link,
  symlink,
  unlink,
} from 'node:fs/promises'
import { basename, join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { insightFile } from '../shared/insightFiles.ts'
import {
  prepareInsight,
  insightMarkdown,
  insightFolder,
  noteName,
} from '../src/domain/insightArchive.ts'
import type { Insight } from '../src/domain/model.ts'
import { linkedFile } from '../src/domain/library.ts'
import { insightSchema } from '../src/domain/backup.ts'

const start: Insight = {
  id: randomUUID(),
  created: '2026-01-01',
  kind: 'idea',
  text: '一次做一件事。',
  reflection: '今天再试试',
  reviews: [],
}
const temp = async () => mkdtemp(join(tmpdir(), 'tickroom-insight-'))

test('随手记 Markdown 只导出可读字段，标题清理、字数和个人开关可保存', () => {
  const item = prepareInsight(
    {
      ...start,
      text: '../bad//name*#^: [a]?\n完整原文',
      taskId: 'TASK_SECRET',
      projectId: 'SECRET',
      note: 'ANOTHER_SECRET',
      picture: 'data:image/png;base64,ABCD',
      reviews: [{ reflection: '想到了例子', day: start.created }],
    },
    false,
  )
  const text = insightMarkdown(item)
  assert.doesNotMatch(text, /SECRET|data:image|tickroom:/)
  assert.match(text, /想到了例子/)
  assert.match(text, /## 我的感悟\n\n今天再试试/)
  assert.doesNotMatch(noteName(item), /[\/\\:*?#[\]^]/)
  assert.equal(insightSchema.parse(item).obsidian?.enabled, false)
  assert.equal(
    insightSchema.safeParse({ ...item, reflection: 'a'.repeat(6001) }).success,
    false,
  )
  assert.equal(
    insightSchema.safeParse({
      ...item,
      obsidian: { ...item.obsidian, file: 'a.md' },
    }).success,
    false,
  )
  assert.equal(prepareInsight(item, true).obsidian?.title, item.obsidian?.title)
})

test('一条一篇，改标题、复习、并发重试都只更新同一文件，关闭后原文件不动', async (t) => {
  const dir = await temp()
  t.after(() => rm(dir, { force: true, recursive: true }))
  const item = prepareInsight(start, true)
  const run = (i: Insight, write = true) => insightFile(dir, i, write)
  const initial = await run(item, false)
  assert.equal(initial.status, 'missing')
  assert.ok(initial.file?.startsWith(insightFolder + '/'))
  assert.deepEqual(await readdir(dir), [])
  const saved = await Promise.all([run(item), run(item), run(item)])
  assert.deepEqual(
    saved.map((s) => s.status),
    ['saved', 'current', 'current'],
  )
  const path = join(dir, basename(initial.file!))
  if (process.platform !== 'win32')
    assert.equal((await lstat(path)).mode & 0o777, 0o600)
  const newer = prepareInsight(
    {
      ...item,
      text: '新的标题',
      reviews: [{ day: start.created, reflection: '写完再看' }],
    },
    true,
  )
  assert.equal((await run(newer, false)).status, 'pending')
  assert.equal((await run(newer)).file, initial.file)
  const content = await readFile(path, 'utf8')
  assert.match(content, /新的标题/)
  assert.match(content, /写完再看/)
  assert.equal(
    (await run(prepareInsight({ ...newer, reflection: '不写入' }, false)))
      .status,
    'changed',
  )
  assert.equal(await readFile(path, 'utf8'), content)
  assert.equal((await readdir(dir)).length, 1)
  const another = await run({ ...item, id: randomUUID() })
  assert.notEqual(another.file, initial.file)
  assert.equal((await readdir(dir)).length, 2)
})
test('保留 Obsidian 续写与换行，合并前再次校验版本，两边冲突不丢字', async (t) => {
  const dir = await temp()
  t.after(() => rm(dir, { force: true, recursive: true }))
  const run = (i: Insight, write = true) => insightFile(dir, i, write)
  const item = prepareInsight(start, true)
  const name = (await run(item)).file!
  const path = join(dir, basename(name))
  const text = (
    (await readFile(path, 'utf8')) + '\n感悟里有 [[外链]]  \n'
  ).replaceAll('\n', '\r\n')
  await writeFile(path, text)
  const newer = prepareInsight({ ...item, text: '原文已更新' }, true)
  const receipt = await run(newer)
  assert.equal(receipt.status, 'reflection')
  assert.equal(receipt.external, undefined)
  assert.equal(receipt.version, undefined)
  const actual = await readFile(path, 'utf8')
  assert.ok(actual.includes('原文已更新'))
  assert.ok(actual.endsWith('感悟里有 [[外链]]  \r\n'))
  const inspection = await run(newer, false)
  assert.equal(inspection.external, '今天再试试\n\n感悟里有 [[外链]]')
  assert.ok(inspection.version)
  const clash = prepareInsight({ ...newer, reflection: '自己的想法' }, true)
  assert.equal((await run(clash)).status, 'conflict')
  assert.equal(await readFile(path, 'utf8'), actual)
  await writeFile(path, actual + '晚上再补充')
  assert.equal(
    (await run(prepareInsight(clash, true, inspection.version))).status,
    'conflict',
  )
  assert.ok((await readFile(path, 'utf8')).endsWith('晚上再补充'))
  const next = await run(clash, false)
  const merged = prepareInsight(
    { ...clash, reflection: clash.reflection + '\n\n' + next.external },
    true,
    next.version,
  )
  assert.equal((await run(merged)).status, 'saved')
  assert.equal((await run(merged, false)).status, 'current')
  const final = await readFile(path, 'utf8')
  assert.match(final, /自己的想法/)
  assert.match(final, /晚上再补充/)
  assert.equal((await readdir(dir)).length, 1)
})
test('不覆盖非管理文件，保护手改正文、硬链接、符号链接与超大文档', async (t) => {
  const dir = await temp()
  t.after(() => rm(dir, { force: true, recursive: true }))
  const item = prepareInsight(start, true)
  const save = () => insightFile(dir, item, true)
  const path = join(dir, basename((await save()).file!))
  const original = await readFile(path, 'utf8')
  for (const value of [
    '同名私有笔记',
    original.replace('一次做一件事', '保留原文'),
  ]) {
    await writeFile(path, value)
    assert.equal((await save()).status, 'edited')
    assert.equal(await readFile(path, 'utf8'), value)
  }
  await writeFile(path, 'a'.repeat(1024 * 1024 + 1))
  assert.equal((await save()).status, 'unavailable')
  await unlink(path)
  const other = join(dir, 'other.md')
  await writeFile(other, 'untouched')
  await link(other, path)
  assert.equal((await save()).status, 'unavailable')
  await unlink(path)
  try {
    await symlink(other, path)
  } catch (e) {
    if (
      process.platform !== 'win32' ||
      (e as NodeJS.ErrnoException).code !== 'EPERM'
    )
      throw e
  }
  if ((await lstat(path).catch(() => null))?.isSymbolicLink())
    assert.equal((await save()).status, 'unavailable')
  assert.equal(await readFile(other, 'utf8'), 'untouched')
})
test('正文跳转仅匹配当前主库的唯一路径，支持中文链接和同名消歧', () => {
  const from = '学习/课题.md'
  const files = [from, '学习/复习.md', '工作/复习.md', '生活/阅读 1.md']
  assert.equal(linkedFile('#wiki:复习', from, files), '学习/复习.md')
  assert.equal(linkedFile('#wiki:阅读%201', from, files), '生活/阅读 1.md')
  assert.equal(linkedFile('../工作/复习.md', from, files), '工作/复习.md')
  assert.equal(linkedFile('#wiki:复习', 'test.md', files), undefined)
  for (const path of [
    '../隐藏.md',
    '../../工作/复习.md',
    'https://other.test/学习/课题.md',
    'bad%2.md',
  ])
    assert.equal(linkedFile(path, from, files), undefined)
})
