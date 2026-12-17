import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import {
  realpathSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
  readdirSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { deliveryExample } from '../src/domain/deliveryExample.ts'
import { blankWorkspace, initialWorkspace } from '../src/domain/seed.ts'
import { WorkspaceDatabase } from '../desktop/database.ts'
import {
  LocalStorage,
  reportName,
  writeMarkdown,
  reportFolder,
} from '../desktop/locations.ts'
import { safeObsidianUrl } from '../desktop/links.ts'

function folder(t: TestContext) {
  const root = realpathSync.native(
    mkdtempSync(join(tmpdir(), 'tickroom-unit-')),
  )
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 4 }))
  return root
}

test('SQLite 逐表存储、中文与特殊键往返，旧修订和损坏的备份不能覆盖有效数据', (t) => {
  const root = folder(t),
    file = join(root, 'workspace.sqlite')
  const db = new WorkspaceDatabase(file)
  const w = initialWorkspace()
  w.notes['abc🏡'] = "标题 ' \n\n正文"
  w.notes['1.2.3'] = ''
  w.goals = [{ id: 'abc', name: '阅读', due: '2027-09', pct: 50 }]
  w.topics[0].obsidian = { vault: '学习', file: '课题/知识点.md' }
  w.noteLinks = { 'abc🏡': { projectId: 'p1', taskId: '1' } }
  w.reports['第一期'] = '报告'
  const expected = JSON.parse(JSON.stringify(w))
  try {
    assert.equal(db.load().data, null)
    assert.equal(db.save(0, w), 1)
    assert.throws(() => db.save(0, blankWorkspace()), /变化/)
    assert.throws(() => db.save(1, { ...w, tasks: [w.tasks[0], w.tasks[0]] }))
    assert.equal(db.load().revision, 1)
    assert.equal(db.report('第一期'), '报告')
  } finally {
    db.close()
  }
  const sqlite = new DatabaseSync(file, { readOnly: true })
  try {
    assert.equal(
      sqlite.prepare('SELECT count(*) AS count FROM tasks').get()?.count,
      w.tasks.length,
    )
    assert.equal(
      sqlite.prepare('SELECT count(*) AS count FROM notes').get()?.count,
      Object.keys(w.notes).length,
    )
  } finally {
    sqlite.close()
  }
  const reopened = new WorkspaceDatabase(file)
  try {
    assert.deepEqual(JSON.parse(JSON.stringify(reopened.load().data)), expected)
    reopened.save(1, blankWorkspace(), true)
    assert.ok(reopened.hasRecovery)
    assert.equal(reopened.load().data?.tasks.length, 0)
    reopened.restorePrevious()
    assert.deepEqual(JSON.parse(JSON.stringify(reopened.load().data)), expected)
  } finally {
    reopened.close()
  }
})
test('从旧 SQLite 添加随手记和日恢复点，连续保存保留首次修改前的原貌', (t) => {
  const file = join(folder(t), 'legacy.sqlite')
  const legacy = new WorkspaceDatabase(file)
  legacy.save(0, initialWorkspace())
  legacy.close()
  const db = new DatabaseSync(file)
  db.exec('DROP TABLE daily_snapshots; DROP TABLE insights')
  db.close()
  const upgraded = new WorkspaceDatabase(file)
  try {
    assert.equal(upgraded.load().data?.insights, undefined)
    const sample = deliveryExample()
    upgraded.save(1, sample)
    upgraded.save(2, { ...sample, dark: !sample.dark })
    const points = upgraded.snapshots()
    assert.equal(points.length, 1)
    assert.equal(points[0].revision, 1)
    assert.equal(upgraded.snapshot(points[0].day).data.projects.length, 3)
    assert.throws(() => upgraded.snapshot('invalid'))
  } finally {
    upgraded.close()
  }
  const reopened = new WorkspaceDatabase(file)
  try {
    assert.equal(reopened.load().data?.insights?.length, 1)
    assert.equal(
      reopened.load().data?.projects[0].experience?.role,
      '接口开发工程师',
    )
  } finally {
    reopened.close()
  }
})
test('第二个连接过期时不覆盖存量数据，意外事务失败不会留下部分写入', (t) => {
  const file = join(folder(t), 'data.sqlite')
  const db = new WorkspaceDatabase(file),
    peer = new WorkspaceDatabase(file)
  try {
    db.save(0, blankWorkspace())
    assert.throws(() => peer.save(0, initialWorkspace()), /覆盖/)
    const helper = new DatabaseSync(file)
    try {
      helper.exec(
        "CREATE TRIGGER stop_insert BEFORE INSERT ON tasks BEGIN SELECT RAISE(ABORT, 'test'); END",
      )
      assert.throws(() => db.save(1, initialWorkspace(), true))
      assert.equal(
        helper.prepare('SELECT count(*) AS count FROM projects').get()?.count,
        0,
      )
      assert.equal(db.hasRecovery, false)
      assert.equal(db.load().revision, 1)
    } finally {
      helper.close()
    }
  } finally {
    db.close()
    peer.close()
  }
})
test('数据库换目录可往返，不覆盖已有文件，拒绝陌生数据库和失联路径', (t) => {
  const root = folder(t),
    dir = join(root, '自选目录'),
    other = join(root, '其他库')
  mkdirSync(dir)
  mkdirSync(other)
  const storage = new LocalStorage(root)
  const original = storage.defaultDatabase
  try {
    storage.db.save(0, initialWorkspace())
    storage.changeDatabase(dir, false)
    assert.ok(storage.db.load().data?.tasks.length)
    storage.db.save(1, blankWorkspace())
    assert.throws(() => storage.changeDatabase(join(root, 'data'), false))
    storage.changeDatabase(join(root, 'data'), true)
    assert.ok(storage.db.load().data?.tasks.length)
    assert.equal(storage.db.file, original)
    writeFileSync(join(other, 'tickroom.sqlite'), '其他数据')
    assert.throws(() => storage.changeDatabase(other, true))
    assert.equal(
      readFileSync(join(other, 'tickroom.sqlite'), 'utf8'),
      '其他数据',
    )
    assert.equal(storage.db.file, original)
    storage.changeDatabase(dir, true)
  } finally {
    storage.db.close()
  }
  const again = new LocalStorage(root)
  try {
    assert.equal(again.db.load().data?.tasks.length, 0)
  } finally {
    again.db.close()
  }
  rmSync(join(dir, 'tickroom.sqlite'))
  assert.throws(() => new LocalStorage(root), /不可用/)
  LocalStorage.recoverLocation(root, original)
  const recovered = new LocalStorage(root)
  try {
    assert.ok(recovered.db.load().data?.tasks.length)
    assert.equal(recovered.info('test').autoArchive, false)
    assert.ok(readdirSync(root).some((f) => f.endsWith('.bak')))
  } finally {
    recovered.db.close()
  }
})
test('报告只导出已保存的内容，同名不同文保留原文件，切换仓库关闭自动写入', (t) => {
  const root = folder(t),
    vault = join(root, '资料库')
  mkdirSync(vault)
  const storage = new LocalStorage(root)
  try {
    storage.chooseVault(vault)
    storage.setArchive('刻间\\报告', true)
    assert.throws(() => storage.archive('未知'))
    const w = blankWorkspace()
    w.reports['日报'] = '初稿'
    storage.db.save(0, w)
    const path = storage.archive('日报')
    assert.equal(path, join(vault, '刻间', '报告', '日报.md'))
    assert.equal(path, storage.archive('日报'))
    writeFileSync(path, '笔记手改')
    assert.notEqual(storage.archive('日报'), path)
    assert.equal(readFileSync(path, 'utf8'), '笔记手改')
    assert.equal(readdirSync(storage.reportPath).length, 2)
    storage.chooseVault('')
    assert.equal(storage.info('1').autoArchive, false)
    assert.throws(() => storage.archive('日报'))
  } finally {
    storage.db.close()
  }
})
test('拒绝越界子目录，文件名适配 Windows', () => {
  for (const unsafe of [
    '',
    '/',
    '../a',
    '..\\abc',
    'a//b',
    'D:/tmp',
    '报告/.obsidian',
    'CON',
    '报告 /文件',
    '外部/..',
    'NUL.md',
  ])
    assert.throws(() => reportFolder(unsafe))
  assert.equal(reportName('aux'), '报告-aux')
  assert.doesNotMatch(reportName('..\\路径/标题:[]*'), /[\\/:*[\]]/)
})
test('阻止报告及笔记列表沿目录链接访问外部位置', async (t) => {
  const root = folder(t),
    vault = join(root, 'vault'),
    external = join(root, 'outside')
  mkdirSync(vault)
  mkdirSync(external)
  try {
    symlinkSync(
      external,
      join(vault, 'link'),
      process.platform === 'win32' ? 'junction' : 'dir',
    )
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'EPERM')
      return t.skip('此运行环境不允许创建目录链接')
    throw err
  }
  assert.throws(() => writeMarkdown(vault, 'link/报告', '秘密', 'abc'))
  assert.equal(readdirSync(external).length, 0)
  writeFileSync(join(external, '外部.md'), '')
  writeFileSync(join(vault, '公开.md'), '')
  const storage = new LocalStorage(root)
  try {
    storage.chooseVault(vault)
    assert.deepEqual((await storage.indexVault()).files, ['公开.md'])
  } finally {
    storage.db.close()
  }
})
test('桌面外链仅接受指定仓库的笔记操作，拒绝任意路径和额外指令', () => {
  assert.equal(
    safeObsidianUrl('obsidian://open?vault=Test&file=Folder%2FA.md'),
    'obsidian://open?vault=Test&file=Folder%2FA.md',
  )
  assert.equal(
    safeObsidianUrl('obsidian://new?vault=Test&file=New.md'),
    'obsidian://new?vault=Test&file=New.md',
  )
  for (const s of [
    'file:///path',
    'obsidian://new?vault=A&file=B&overwrite=true',
    'obsidian://open?vault=Test&file=..%2Fsecret',
    'obsidian://open?vault=A&vault=B',
    'obsidian://open?path=x',
  ])
    assert.throws(() => safeObsidianUrl(s))
})

test('复用已选报告库只列出 Markdown 相对路径，跳过隐藏目录并响应解除授权', async (t) => {
  const root = folder(t),
    vault = join(root, '测试仓库')
  mkdirSync(join(vault, '课程'), { recursive: true })
  mkdirSync(join(vault, '.obsidian'))
  writeFileSync(join(vault, '课程', '入门.md'), '本机正文')
  writeFileSync(join(vault, '附件.png'), '')
  writeFileSync(join(vault, '.obsidian', '配置.md'), '')
  const storage = new LocalStorage(root)
  try {
    await assert.rejects(storage.indexVault(), /先选择/)
    storage.chooseVault(vault)
    assert.deepEqual(await storage.indexVault(), {
      vault: '测试仓库',
      files: ['课程/入门.md'],
    })
    storage.chooseVault('')
    await assert.rejects(storage.indexVault(), /先选择/)
  } finally {
    storage.db.close()
  }
})
