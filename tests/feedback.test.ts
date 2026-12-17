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
