import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile, rm, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import {
  prepareInsight,
  appendContent,
  insightLink,
} from '../src/domain/insightArchive.ts'
import { appendNote, previewNote } from '../shared/vaultAccess.ts'
test('分类笔记仅追加原文和感悟，保留头部、BOM 和换行，重复确认不会二次写入', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'tickroom-append-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const file = '歌单.md',
    path = join(root, file)
  const item = prepareInsight(
    {
      id: 'song',
      text: '晚风',
      reflection: '轻快的吉他',
      kind: 'idea',
      created: '2026-12-20',
      reviews: [],
      projectId: 'private',
      picture: 'private',
    },
    false,
    undefined,
    file,
  )
  assert.ok(!appendContent(item).includes('private'))
  assert.ok(!insightLink.safeParse({ ...item.obsidian, enabled: true }).success)
  const original =
    '\uFEFF---\r\ntitle: 音乐\r\n---\r\n' + '音乐'.repeat(350) + '\r\n'
  await writeFile(path, original)
  const preview = await previewNote(root, file)
  assert.equal(preview.tail.length, 320)
  const run = () => appendNote(root, file, preview.version, item)
  assert.deepEqual(
    (await Promise.all([run(), run()])).map((r) => r.status),
    ['appended', 'duplicate'],
  )
  const result = await readFile(path, 'utf8')
  assert.ok(
    result.startsWith(original + '\r\n### ') && result.includes('轻快的吉他'),
  )
  assert.ok(!result.replaceAll('\r\n', '').includes('\n'))
  await writeFile(path, 'x'.repeat(1024 * 1024 - 1))
  assert.equal(
    (
      await appendNote(
        root,
        file,
        (await previewNote(root, file)).version,
        item,
      )
    ).status,
    'oversize',
  )
  await rm(path)
  assert.equal((await run()).status, 'unavailable')
  assert.deepEqual(await readdir(root), [])
})
