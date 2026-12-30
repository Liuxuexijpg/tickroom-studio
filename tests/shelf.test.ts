import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  linkSync,
  symlinkSync,
  rmSync,
  truncateSync,
  readdirSync,
} from 'node:fs'
import { join, parse } from 'node:path'
import { tmpdir } from 'node:os'
import { LocalShelf, parseShelf, shelfCommand } from '../desktop/shelf-store.ts'
import {
  documentPreview,
  scanShelf,
  readShelf,
  safeRoot,
  maxSource,
} from '../desktop/shelf-files.ts'
import { archiveXml, sampleMaterials } from './fixtures/materials.ts'
function group(id = 'p') {
  return parseShelf({
    project: id,
    groups: [
      {
        id,
        name: '项目 ' + id,
        targets: [
          { id: 'p', kind: 'project', title: '本项目' },
          { id: 'version:1', kind: 'version', title: 'V1.0' },
        ],
      },
    ],
  })
}
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'tickroom-shelf-'))
  const dir = join(root, '项目资料')
  mkdirSync(dir)
  sampleMaterials(dir)
  return {
    root,
    dir,
    dispose: () =>
      rmSync(root, { recursive: true, force: true, maxRetries: 4 }),
  }
}
test('本机资料只允许用户选择的具体目录，跳过隐藏、链接、超限和已更新文件', async () => {
  const { root, dir, dispose } = fixture()
  try {
    await assert.rejects(safeRoot(parse(dir).root))
    await assert.rejects(safeRoot('relative'))
    mkdirSync(join(root, '外部'))
    writeFileSync(join(root, '外部', 'outside.txt'), 'other')
    symlinkSync(
      join(root, '外部'),
      join(dir, 'link'),
      process.platform === 'win32' ? 'junction' : 'dir',
    )
    linkSync(join(root, '外部', 'outside.txt'), join(dir, 'hard.txt'))
    writeFileSync(join(dir, '.hidden.txt'), 'hidden')
    writeFileSync(join(dir, '~$tmp.xlsx'), 'tmp')
    writeFileSync(join(dir, 'hidden.exe'), 'executable')
    const { files } = await scanShelf(dir)
    assert.equal(files.length, 6)
    const f = files.find((i) => i.ext === 'md')!
    await assert.rejects(readShelf(dir, { ...f, name: '../外部/outside.txt' }))
    await assert.rejects(readShelf(dir, { ...f, name: 'link/outside.txt' }))
    await assert.rejects(readShelf(dir, { ...f, name: 'hard.txt' }))
    writeFileSync(join(dir, f.name), 'file changed')
    await assert.rejects(readShelf(dir, f), /更新/)
    truncateSync(join(dir, f.name), maxSource + 1)
    const changed = (await scanShelf(dir)).files.find((i) => i.key === f.key)!
    await assert.rejects(readShelf(dir, changed), /24 MiB/)
    assert.equal(
      shelfCommand.safeParse({ kind: 'preview', file: dir, key: 'fake' })
        .success,
      false,
    )
    assert.throws(() => parseShelf({ project: 'missing', groups: [group()] }))
  } finally {
    dispose()
  }
})
test('预览只提取正文和表格，拒绝外部实体、过深嵌套和解压超限的文档', async () => {
  const { dir, dispose } = fixture()
  try {
    const { files } = await scanShelf(dir)
    const buf = async (ext: string) =>
      readShelf(
        dir,
        files.find((x) => x.ext === ext)!,
      )
    for (const [ext, word] of [
      ['docx', '出库重试 & 数量核对'],
      ['xlsx', '通过项\t17'],
      ['pptx', '复盘下一步'],
      ['md', '联调资料'],
    ]) {
      const preview = await documentPreview(ext, await buf(ext))
      assert.ok(preview.kind === 'text' && preview.text.includes(word))
    }
    assert.equal((await documentPreview('pdf', await buf('pdf'))).kind, 'pdf')
    assert.equal((await documentPreview('png', await buf('png'))).kind, 'image')
    const doc = (xml: string) =>
      documentPreview('docx', archiveXml({ 'word/document.xml': xml }))
    await assert.rejects(doc('<!DOCTYPE d><d/>'), /外部引用/)
    await assert.rejects(doc('<d>'.repeat(97) + '</d>'.repeat(97)), /嵌套/)
    await assert.rejects(
      doc('<d>' + 'a'.repeat(6 * 1024 * 1024) + '</d>'),
      /过大/,
    )
    await assert.rejects(documentPreview('pdf', Buffer.from('x')))
    await assert.rejects(documentPreview('svg', Buffer.from('x')))
  } finally {
    dispose()
  }
})
test('同一本机工作区跨项目显示文件引用，账号与工作区隔离，副本独立校验并能移除', async () => {
  const { dir, root, dispose } = fixture()
  try {
    const first = new LocalShelf(root, 'local', group())
    const second = new LocalShelf(root, 'local', group('z'))
    const other = new LocalShelf(root, 'cloud', group())
    const { files } = await first.bind(dir)
    const md = files.find((f) => f.ext === 'md')!
    const record = (await first.attach(md.key, 'version:1')).links[0]
    assert.ok(record.copy)
    await assert.rejects(first.attach(md.key, 'version:1'), /下一版/)
    assert.equal((await second.bind(dir)).links.length, 1)
    await assert.rejects(second.copy(record.id))
    await assert.rejects(second.remove(record.id))
    assert.equal((await other.bind(dir)).links.length, 0)
    await assert.rejects(other.copy(record.id))
    assert.equal((await second.attach(md.key, 'p')).links.length, 2)
    writeFileSync(join(dir, md.name), '新稿')
    await first.bind('')
    await assert.rejects(first.preview(md.key))
    const old = await first.copy(record.id)
    assert.ok(old.kind === 'text' && old.text.includes('第 1 版'))
    const sub = 'project-files'
    const file = readdirSync(join(root, sub), {
      recursive: true,
      encoding: 'utf8',
    }).find((name) => name.endsWith(record.id + '.bin'))!
    writeFileSync(join(root, sub, file), Buffer.alloc(record.size))
    await assert.rejects(first.copy(record.id), /校验/)
    assert.equal((await first.remove(record.id)).links.length, 0)
    await assert.rejects(first.copy(record.id))
    assert.equal((await second.load()).links.length, 1)
    const current = await second.preview(md.key)
    assert.ok(current.kind === 'text' && current.text === '新稿')
    const all = first.inventory()
    assert.equal(all.links.length, 1)
    await first.remove(all.links[0].id, true)
    assert.equal((await second.load()).links.length, 0)
    await assert.rejects(first.forget(all.paths[0].key, 'wrong value'))
    await first.forget(all.paths[0].key, all.paths[0].value)
    assert.equal((await second.load()).folder, '')
  } finally {
    dispose()
  }
})
