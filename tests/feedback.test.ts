import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import {
  emptyBook,
  issueBook,
  issueMarkdown,
  latest,
  recordChange,
} from '../src/domain/feedback.ts'
import { splitHeading } from '../src/domain/heading.ts'
import { localFeedback } from '../desktop/feedback.ts'
const ask = {
  kind: 'create',
  revision: 0,
  area: '知识库',
  priority: 'high',
  type: 'idea',
  title: '加入快捷键',
  description: '编辑时需要快捷键。',
}
test('反馈单独保存，原编号不变，可验收、确认、重开，重复提交被阻止', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'tickroom-feedback-'))
  try {
    const service = localFeedback(tmp, 'test')
    assert.deepEqual(service.read(), emptyBook())
    const draft = service.write(ask)
    assert.equal(draft.items[0].number, 1)
    assert.throws(() => service.write(ask))
    const next = (status: string, revision: number) =>
      service.write({
        kind: 'comment',
        revision,
        number: 1,
        status,
        text: '补充',
      })
    next('active', 1)
    next('verify', 2)
    next('closed', 3)
    assert.throws(() => next('active', 4))
    next('reopened', 4)
    next('reopened', 5)
    const saved = localFeedback(tmp, 'next').read()
    assert.equal(latest(saved.items[0]).status, 'reopened')
    assert.equal(saved.items[0].history.length, 6)
    assert.match(issueMarkdown(saved.items[0]), /待验收/)
    assert.deepEqual(readdirSync(tmp), ['feedback.json'])
    assert.throws(() => issueBook.parse({ ...saved, revision: 0 }))
    assert.throws(() =>
      recordChange(emptyBook(), { ...ask, workspace: 'private' }, 'test'),
    )
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
})
test('修改反馈保留状态、编号和已有跟进，拒绝过期、无变化或混入状态的编辑', () => {
  const created = recordChange(emptyBook(), ask, 'v1')
  const active = recordChange(
    created,
    { kind: 'comment', number: 1, revision: 1, text: '在做', status: 'active' },
    'v2',
  )
  const edit = {
    ...ask,
    kind: 'edit',
    number: 1,
    title: '更换快捷键',
    priority: 'low',
    revision: 2,
  }
  const saved = recordChange(active, edit, 'v3')
  assert.deepEqual(saved.items[0].history.slice(0, -1), active.items[0].history)
  assert.equal(saved.revision, 3)
  assert.equal(saved.items[0].number, 1)
  assert.equal(latest(saved.items[0]).status, 'active')
  assert.equal(latest(saved.items[0]).text, '已编辑标题、优先级')
  assert.match(issueMarkdown(saved.items[0]), /更换快捷键/)
  assert.throws(() => recordChange(saved, edit, 'v3'), /刷新/)
  assert.throws(
    () => recordChange(saved, { ...edit, revision: 3 }, 'v3'),
    /没有变化/,
  )
  assert.throws(() => recordChange(active, { ...edit, status: 'closed' }, 'v3'))
  assert.throws(() => recordChange(active, { ...edit, number: 2 }, 'v3'))
})
test('长标题按句子拆分并保留后文，不截断表情符号', () => {
  const raw = '提交前再核对一次。' + '回归测试'.repeat(40)
  const result = splitHeading(raw, 120)
  assert.equal(result.title, '提交前再核对一次。')
  assert.equal(result.title + result.extra, raw)
  const emoji = splitHeading('A'.repeat(99) + '💡一起讨论', 100)
  assert.equal(emoji.title.length, 99)
  assert.equal(emoji.extra, '💡一起讨论')
  assert.equal(splitHeading('短任务', 100).extra, '')
})
