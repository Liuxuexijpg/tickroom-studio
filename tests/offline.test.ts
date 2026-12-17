import test from 'node:test'
import assert from 'node:assert/strict'
import { deviceKey, sealDevice, unsealDevice } from '../src/domain/offline.ts'
import { taskConflicts } from '../src/domain/conflicts.ts'
import { initialWorkspace } from '../src/domain/seed.ts'
import { same } from '../src/domain/cloud.ts'

test('离线副本只持久化密文，验证口令、随机数、篡改和增删改的完整往返', async () => {
  const owner = { name: 'tester', account: 1, identity: crypto.randomUUID() }
  const password = crypto.randomUUID()
  const secret = await deviceKey(password)
  assert.equal(secret.key.extractable, false)
  await assert.rejects(() => deviceKey('short'))
  const base = { revision: 204, data: initialWorkspace() }
  const next = structuredClone(base.data)
  next.tasks.splice(1, 1)
  next.tasks[0].title = '尚未同步的私人标题'
  next.notes['补充'] = '测试离线添加'
  const a = await sealDevice(secret, owner, base, next)
  const b = await sealDevice(secret, owner, base, next)
  assert.notDeepEqual(a.iv, b.iv)
  assert.notDeepEqual(a.ciphertext, b.ciphertext)
  assert.deepEqual(Object.keys(a).sort(), [
    'ciphertext',
    'iv',
    'salt',
    'stamp',
    'version',
  ])
  assert(!new TextDecoder().decode(a.ciphertext).includes('尚未同步的私人标题'))
  const reopened = await unsealDevice(a, password)
  assert(same(reopened.current, next))
  assert.equal(reopened.data.base.revision, 204)
  assert.equal(reopened.data.identity, owner.identity)
  assert.equal(reopened.data.patch.length, 3)
  await assert.rejects(() => unsealDevice(a, crypto.randomUUID()))
  await assert.rejects(() => unsealDevice({ ...a, stamp: b.stamp }, password))
  new Uint8Array(a.ciphertext)[0] ^= 1
  await assert.rejects(() => unsealDevice(a, password))
  await assert.rejects(() =>
    sealDevice(secret, { ...owner, account: 0 }, base, next),
  )
})

test('选择本机或云端时保留其他记录，只在独立任务上允许选择', () => {
  const base = initialWorkspace(),
    mine = structuredClone(base),
    remote = structuredClone(base)
  mine.tasks[0].title = '本机变更'
  mine.tasks[1].title = '无冲突'
  remote.tasks[0].title = '云端变更'
  remote.notes['其他'] = '仍应保留'
  const choice = taskConflicts(base, mine, remote)!
  assert.equal(choice.collisions.length, 1)
  const local = choice.resolve(new Set([mine.tasks[0].id]))
  assert.equal(local.tasks[0].title, '本机变更')
  assert.equal(local.notes['其他'], '仍应保留')
  const cloud = choice.resolve(new Set())
  assert.equal(cloud.tasks[0].title, '云端变更')
  assert.equal(cloud.tasks[1].title, '无冲突')
  mine.tasks[0].repeat = 'weekly'
  assert.equal(taskConflicts(base, mine, remote), null)
  delete mine.tasks[0].repeat
  const removed = structuredClone(remote)
  removed.tasks.shift()
  assert.equal(taskConflicts(base, mine, removed), null)
  remote.projects[0].name = '同时更改项目'
  assert.equal(taskConflicts(base, mine, remote), null)
})
