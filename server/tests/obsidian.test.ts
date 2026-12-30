import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import {
  mkdtemp,
  rm,
  mkdir,
  writeFile,
  readFile,
  readdir,
  symlink,
  link,
  appendFile,
  rename,
} from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { createApp } from '../src/app.ts'
import { digest } from '../src/auth.ts'
import { localFiles } from '../src/vaultFiles.ts'
import { fileServer, socketFiles } from '../src/vaultSocket.ts'
import {
  insightFolder,
  prepareInsight,
} from '../../src/domain/insightArchive.ts'
import type { Insight } from '../../src/domain/model.ts'

test('主库只向机主返回可见 Markdown，目录隔离和单条归档经过私有文件服务', async (t) => {
  const temp = await mkdtemp(join(tmpdir(), 'tr-'))
  const root = join(temp, 'Vault'),
    directory = join(root, insightFolder)
  await mkdir(directory, { recursive: true })
  await mkdir(join(root, '.obsidian'))
  await mkdir(join(root, '课程'))
  const example = '课程/学习 记录.md'
  const body = '# 仅限这篇\n\n思路和 [[计划]]。'
  await writeFile(join(root, example), body)
  await writeFile(join(root, 'read.MD'), 'another')
  await writeFile(join(root, 'private.txt'), 'hidden')
  await writeFile(join(root, '.obsidian', 'private.md'), 'hidden')
  await writeFile(join(root, '.secret.md'), 'hidden')
  await writeFile(join(root, 'large.md'), 'a'.repeat(1024 * 1024 + 1))
  await writeFile(join(root, 'bad.md'), Buffer.from([255, 251, 0]))
  await writeFile(join(temp, 'outside.md'), 'hidden')
  await link(join(temp, 'outside.md'), join(root, 'hard.md'))
  await symlink(
    temp,
    join(root, 'alias'),
    process.platform === 'win32' ? 'junction' : 'dir',
  )
  const db = new PGlite()
  const socket =
    process.platform === 'win32'
      ? '\\\\.\\pipe\\tr-' + randomUUID()
      : join(temp, 'file.sock')
  const bridge = fileServer(localFiles({ root, directory, appendRoot: root }))
  bridge.listen(socket)
  await once(bridge, 'listening')
  const origin = 'https://test.invalid',
    code = randomUUID()
  const app = await createApp({
    db,
    origin,
    activationHash: digest(code),
    expires: Date.now() + 60000,
    obsidian: { socket, vault: 'MyVault' },
  })
  t.after(async () => {
    await app.close()
    await db.close()
    await new Promise<void>((done) => bridge.close(() => done()))
    await rm(temp, { force: true, recursive: true })
  })
  const req = async (
    path: string,
    cookie = '',
    payload?: object,
    method: 'GET' | 'POST' | 'PATCH' = payload ? 'POST' : 'GET',
  ) => {
    const result = await app.inject({
      method,
      url: '/api/' + path,
      headers: {
        host: 'test.invalid',
        origin,
        cookie,
        'x-tickroom': '1',
        ...(payload ? { 'content-type': 'application/json' } : {}),
      },
      payload,
    })
    assert.ok(
      !result.body.includes(root) && !result.body.includes('outside.md'),
    )
    return result
  }
  const login = async (account: object) => {
    const res = await req('login', '', account)
    assert.equal(res.statusCode, 200)
    return String(res.headers['set-cookie']).split(';')[0]
  }
  const owner = await login({ name: 'primary', password: randomUUID(), code })
  const family = { name: 'guest', password: randomUUID() }
  await req(
    'family',
    owner,
    { kind: 'create', name: '家庭', alias: '甲' },
    'PATCH',
  )
  const invite = (await req('family/invite', owner, {})).json()
  await req('family/join', '', { ...family, alias: '乙', code: invite.code })
  const guest = await login(family)
  for (const [path, request] of [
    ['obsidian', undefined],
    ['obsidian/files', undefined],
    ['obsidian/read', { file: example }],
    ['obsidian/note', {}],
    ['obsidian/preview', { file: example }],
    ['obsidian/append', {}],
    ['obsidian/check', {}],
  ] as const) {
    assert.equal((await req(path, '', request)).statusCode, 401)
    assert.equal((await req(path, guest, request)).statusCode, 403)
  }
  assert.deepEqual((await req('obsidian', owner)).json(), {
    configured: true,
    available: true,
    canBrowse: true,
    canWrite: true,
    canAppend: true,
    folder: insightFolder,
    vault: 'MyVault',
  })
  const listing = await req('obsidian/files', owner)
  assert.equal(listing.headers['cache-control'], 'private, no-store')
  assert.equal(listing.body.includes('仅限这篇'), false)
  assert.deepEqual(
    listing.json().files.sort(),
    ['read.MD', example, 'large.md', 'bad.md'].sort(),
  )
  assert.equal(
    (await req('obsidian/read', owner, { file: example })).json().body,
    body,
  )
  for (const file of [
    '.secret.md',
    '.obsidian/private.md',
    '/root.md',
    './file.md',
    '../outside.md',
    'foo/../outside.md',
    'not.txt',
    'folder\\note.md',
    'C:/note.md',
    'folder//note.md',
    'hello\n.md',
  ]) {
    assert.equal((await req('obsidian/read', owner, { file })).statusCode, 422)
  }
  for (const file of [
    'hard.md',
    'alias/outside.md',
    'large.md',
    'bad.md',
    'none.md',
  ]) {
    assert.equal((await req('obsidian/read', owner, { file })).statusCode, 404)
  }
  await assert.rejects(() =>
    socketFiles(socket)({ kind: 'read', file: '../outside.md' }),
  )
  assert.deepEqual(await localFiles({ root })({ kind: 'info' }), {
    canBrowse: true,
    canWrite: false,
  })
  assert.deepEqual(await localFiles({ directory })({ kind: 'info' }), {
    canBrowse: false,
    canWrite: true,
  })
  const first = prepareInsight(
    {
      id: randomUUID(),
      created: '2026-02-10',
      kind: 'idea',
      text: '先做一件小事',
      reviews: [],
    },
    true,
  )
  const save = async (cookie: string, revision: number, item?: Insight) => {
    return req(
      'workspace',
      cookie,
      {
        revision,
        operation: randomUUID(),
        patch: [
          { type: 'row', field: 'insights', id: first.id, value: item || null },
        ],
      },
      'PATCH',
    )
  }
  const ask = (i: Insight, action = 'inspect') => ({
    id: i.id,
    request: i.obsidian!.request,
    action,
  })
  assert.equal((await save(guest, 0, first)).statusCode, 200)
  assert.deepEqual(await readdir(directory), [])
  assert.equal((await save(owner, 99, first)).statusCode, 409)
  assert.deepEqual(await readdir(directory), [])
  const saved = (await save(owner, 0, first)).json()
  assert.equal(saved.notes[0].result.status, 'saved')
  const file = saved.notes[0].result.file
  assert.equal(
    (await req('obsidian/note', owner, { ...ask(first), file: 'read.MD' }))
      .statusCode,
    422,
  )
  assert.equal(
    (await req('obsidian/note', owner, ask(first))).json().status,
    'current',
  )
  const path = join(root, file)
  await appendFile(path, '外部感悟')
  const next = prepareInsight({ ...first, text: '先做完最重要的一件事' }, true)
  const changed = (await save(owner, 1, next)).json()
  assert.deepEqual(changed.notes[0].result, { status: 'reflection', file })
  assert.equal(
    (await req('obsidian/note', owner, ask(first, 'write'))).json().status,
    'changed',
  )
  assert.equal(
    (await req('obsidian/note', owner, ask(next))).json().external,
    '外部感悟',
  )
  assert.ok(!(await req('workspace', owner)).body.includes('外部感悟'))
  const disabled = prepareInsight({ ...next, text: '仅刻间' }, false)
  await save(owner, 2, disabled)
  assert.equal(
    (await req('obsidian/note', owner, ask(disabled, 'write'))).json().status,
    'changed',
  )
  const after = await readFile(path, 'utf8')
  assert.ok(after.includes('外部感悟') && !after.includes('仅刻间'))
  const restored = (await req('workspace', owner)).json()
  restored.data.insights = [
    prepareInsight({ ...first, id: randomUUID() }, true),
  ]
  assert.equal(
    (
      await req(
        'workspace',
        owner,
        { revision: 3, operation: randomUUID(), restore: restored.data },
        'PATCH',
      )
    ).statusCode,
    200,
  )
  assert.equal((await readdir(directory)).length, 1)
  await rename(directory, directory + '-old')
  const fresh = prepareInsight(first, true)
  const unavailable = await save(owner, 4, fresh)
  assert.equal(unavailable.statusCode, 200)
  assert.equal(unavailable.json().notes[0].result.status, 'unavailable')
  await rename(directory + '-old', directory)
  assert.equal(
    (await req('obsidian/note', owner, ask(fresh, 'write'))).json().status,
    'reflection',
  )
  await save(owner, 5)
  assert.equal((await readdir(directory)).length, 1)
  assert.equal(await readFile(join(root, example), 'utf8'), body)
  assert.equal(await readFile(join(temp, 'outside.md'), 'utf8'), 'hidden')
  await assert.rejects(localFiles({ root })({ kind: 'preview', file: example }))
  await assert.rejects(
    localFiles({ root, appendRoot: temp })({ kind: 'preview', file: example }),
  )
  for (const file of [
    'bad.md',
    'hard.md',
    'alias/outside.md',
    'large.md',
    'missing.md',
    '../outside.md',
    '.obsidian/private.md',
  ]) {
    assert.ok(
      (await req('obsidian/preview', owner, { file })).statusCode >= 400,
    )
  }
  const preview = (
    await req('obsidian/preview', owner, { file: example })
  ).json()
  assert.equal(preview.tail, body)
  const item = prepareInsight(
    { ...first, reflection: '留一份感悟' },
    false,
    undefined,
    example,
  )
  assert.equal((await save(owner, 6, item)).statusCode, 200)
  assert.equal(await readFile(join(root, example), 'utf8'), body)
  const input = {
    file: example,
    version: preview.version,
    request: item.obsidian!.request,
    id: item.id,
  }
  const append = async (change = {}) =>
    (await req('obsidian/append', owner, { ...input, ...change })).json().status
  assert.equal(
    (await req('obsidian/append', owner, { ...input, text: '不能提交正文' }))
      .statusCode,
    422,
  )
  assert.equal(await append({ file: 'read.MD' }), 'changed')
  assert.equal(await append({ request: randomUUID() }), 'changed')
  await appendFile(join(root, example), '同步写入')
  assert.equal(await append(), 'changed')
  assert.equal(await readFile(join(root, example), 'utf8'), body + '同步写入')
  input.version = (
    await req('obsidian/preview', owner, { file: example })
  ).json().version
  assert.equal(await append(), 'appended')
  assert.equal(await append(), 'duplicate')
  const final = await readFile(join(root, example), 'utf8')
  assert.ok(
    final.startsWith(body + '同步写入\n\n### ') && final.includes('留一份感悟'),
  )
  assert.equal(final.split('先做一件小事').length, 2)
  assert.equal(await readFile(join(root, 'read.MD'), 'utf8'), 'another')
  assert.equal((await readdir(directory)).length, 1)

  const label = '复习关键路径 🌿'
  const binding = {
    file: example,
    key: randomUUID(),
    synced: false,
    title: label,
  }
  const sample =
    '\uFEFF---\r\ntags: 复盘\r\n---\r\n感悟与标点 🧭\r\n- [ ] ' +
    label +
    '\r\n- [ ] 另一件事\r\n'
  await writeFile(join(root, example), sample)
  const box = {
    taskId: randomUUID(),
    key: binding.key,
    expected: true,
    synced: false,
  }
  const check = async (changes = {}) =>
    (await req('obsidian/check', owner, { ...box, ...changes })).json()
  assert.equal((await check()).status, 'changed')
  const row = {
    id: box.taskId,
    title: '复习',
    area: 'study',
    source: 'study',
    status: 'todo',
    done: true,
    due: '',
    priority: 'medium',
    vaultCheck: binding,
  }
  const result = await req(
    'workspace',
    owner,
    {
      revision: 7,
      operation: randomUUID(),
      patch: [{ type: 'row', field: 'tasks', id: box.taskId, value: row }],
    },
    'PATCH',
  )
  assert.equal(result.statusCode, 200, result.body)
  assert.equal((await check({ expected: false })).status, 'changed')
  assert.equal((await check({ key: randomUUID() })).status, 'changed')
  assert.equal(
    (await req('obsidian/check', owner, { ...box, file: 'else.md' }))
      .statusCode,
    422,
  )
  const read = await check()
  assert.equal(read.status, 'ready')
  assert.equal(read.done, false)
  assert.ok(!JSON.stringify(read).includes('感悟'))
  await appendFile(join(root, example), '移动端续写')
  assert.equal((await check({ version: read.version })).status, 'changed')
  assert.equal(
    await readFile(join(root, example), 'utf8'),
    sample + '移动端续写',
  )
  const write = { version: (await check()).version }
  assert.equal((await check(write)).status, 'written')
  assert.equal(
    await readFile(join(root, example), 'utf8'),
    sample.replace('- [ ]', '- [x]') + '移动端续写',
  )
  assert.equal((await check(write)).status, 'changed')
  assert.equal((await check()).done, true)
  await appendFile(join(root, example), '\r\n- [ ] ' + label)
  assert.equal((await check()).status, 'missing')
  await writeFile(join(root, example), '新标题')
  assert.equal((await check()).status, 'missing')
  const request = {
    kind: 'checkbox' as const,
    file: example,
    title: label,
    done: true,
  }
  await assert.rejects(localFiles({ root })(request))
  await assert.rejects(localFiles({ root, appendRoot: temp })(request))
  for (const file of [
    'alias/other.md',
    'hard.md',
    '../outside.md',
    '.obsidian/private.md',
  ]) {
    const reply = await localFiles({ root, appendRoot: root })({
      ...request,
      file,
    })
    assert.equal(reply.status, 'unavailable')
  }
})
