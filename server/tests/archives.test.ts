import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dailyArchives, staleArchives } from '../src/archives.ts'

test('整库备份保留最近七天和四个更早周次，只轮转自己的日备份', () => {
  const files = Array.from(
    { length: 68 },
    (_, i) =>
      'tickroom-auto-' +
      new Date(Date.UTC(2026, 7, 1 + i)).toISOString().slice(0, 10) +
      '.dump',
  )
  const unrelated = [
    'manual.dump',
    'pre-upgrade.dump',
    'archive.tmp',
    'tickroom-auto-2026-01-01.dump.keep',
  ]
  const old = new Set(staleArchives([...files, ...unrelated]))
  const retained = files.filter((f) => !old.has(f))
  assert.equal(retained.length, 11)
  assert.deepEqual(retained.slice(-7), files.slice(-7))
  assert(unrelated.every((s) => !old.has(s)))
  assert.equal(staleArchives(files.slice(0, 6)).length, 0)
})
test('未配置归档时不会写文件，错误配置不会导致请求失败或连续重试', async () => {
  const db = {
    async query() {
      throw Error('unexpected DB call')
    },
  }
  const off = dailyArchives(db, { directory: undefined })
  await off.ensure()
  assert.equal(off.status().state, 'disabled')
  let attempts = 0,
    now = Date.now()
  const arch = dailyArchives(db, {
    directory: 'not-an-absolute-path',
    now: () => now,
    reportFailure: () => attempts++,
  })
  await Promise.all([arch.ensure(), arch.ensure()])
  assert.equal(attempts, 1)
  assert.equal(arch.status().state, 'error')
  await arch.ensure()
  assert.equal(attempts, 1)
  now += 16 * 60000
  await arch.ensure()
  assert.equal(attempts, 2)
})
