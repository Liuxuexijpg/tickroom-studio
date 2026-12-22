import test from 'node:test'
import assert from 'node:assert/strict'
import { noteHierarchy, hierarchyRows } from '../src/domain/library.ts'
test('目录逐层展开，区分同名文件，按自然顺序显示，目录搜索保留层次', () => {
  const files = [
    '读书/摘录/书10.md',
    '音乐/摘录/书2.md',
    '读书/摘录/书2.md',
    '读书/摘录/书2.md',
    '首页.md',
  ]
  const tree = noteHierarchy(files)
  assert.equal(tree.count, 4)
  assert.deepEqual(
    hierarchyRows(tree, () => false).map((r) => r.count),
    [2, 1, 0],
  )
  assert.deepEqual(
    hierarchyRows(tree, (p) => p.startsWith('读书'))
      .filter((r) => !r.count)
      .map((r) => r.path),
    ['读书/摘录/书2.md', '读书/摘录/书10.md', '首页.md'],
  )
  assert.equal(noteHierarchy(files, '摘录/书2').count, 2)
  assert.equal(noteHierarchy(files, '读书').count, 2)
  assert.equal(noteHierarchy(files, '未知').count, 0)
})
