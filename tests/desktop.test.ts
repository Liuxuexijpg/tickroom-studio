import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { initialWorkspace, blankWorkspace } from '../src/domain/seed.ts'
import { applyPlans, localPlans } from '../src/domain/capture.ts'
import { finishSegment } from '../src/domain/focus.ts'
import { dateKey } from '../src/domain/dates.ts'
import { DevicePreferences } from '../desktop/preferences.ts'
import {
  ReminderLog,
  dueNotices,
  notificationFor,
} from '../desktop/reminders.ts'
import { WindowsUpdates, installer } from '../desktop/updates.ts'
import type { NsisUpdater } from 'electron-updater'
import type { UpdateStatus } from '../src/domain/runtime.ts'

function temporary(t: { after: (fn: () => void) => void }) {
  const profile = mkdtempSync(join(tmpdir(), 'tickroom-desktop-'))
  t.after(() =>
    rmSync(profile, { recursive: true, force: true, maxRetries: 5 }),
  )
  return profile
}
const at = new Date('2027-01-04T09:15:00')
const today = dateKey(at)
function routine() {
  const w = blankWorkspace()
  return applyPlans(
    w,
    localPlans(
      w,
      '每天早上9点学习英语，今天9点半整理房间，今天发邮件，明天早上8点打扫房间',
      today,
    ),
  )
}
test('桌面偏好单独保存，不写密钥、绝对路径或 Windows 自启项', (t) => {
  const root = temporary(t)
  const settings = new DevicePreferences(root)
  assert.deepEqual(settings.value, {
    closeToTray: true,
    notifications: true,
    hideDetails: true,
    reviewIdle: false,
    autoCheck: true,
  })
  settings.change('notifications', false)
  settings.change('autoCheck', false)
  settings.change('closeToTray', false)
  assert.throws(() => settings.change('unknown' as never, false))
  assert.throws(() => settings.change('startOnLogin' as never, true))
  assert.throws(() => settings.change('notifications', 'yes' as never))
  assert.deepEqual(new DevicePreferences(root).value, settings.value)
  const file = join(root, 'desktop.json')
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), settings.value)
  writeFileSync(file, '{')
  const recovered = new DevicePreferences(root)
  assert.ok(recovered.warning)
  assert.equal(recovered.value.notifications, false)
  assert.equal(recovered.value.autoCheck, false)
  recovered.change('notifications', true)
  assert.equal(recovered.warning, '')
})

test('本机提醒按今天到点的任务筛选，过滤已完成、已归档、无时间和其他日期', () => {
  const w = routine()
  const list = dueNotices(w, at)
  assert.equal(list.length, 1)
  assert.deepEqual(list[0].intent, { kind: 'task', id: w.tasks[0].id })
  assert.ok(!notificationFor(list, true)!.body.includes('英语'))
  assert.match(notificationFor(list, false)!.body, /学习英语/)
  assert.equal(dueNotices(w, new Date('2027-01-04T08:59:00')).length, 0)
  const later = dueNotices(w, new Date('2027-01-04T09:30:00'))
  assert.equal(later.length, 2)
  assert.equal(notificationFor(later, false)?.intent.kind, 'agenda')
  assert.deepEqual(notificationFor([], false), undefined)
  w.tasks[0].done = true
  assert.equal(dueNotices(w, at).length, 0)
  w.tasks[0].done = false
  const project = { ...initialWorkspace().projects[0], archived: true }
  w.projects = [project]
  w.tasks[0].source = project.id
  assert.equal(dueNotices(w, at).length, 0)
})
test('唤醒与重启不重复提醒，切换数据库及调整时间独立判定，只保存当天摘要', (t) => {
  const root = temporary(t)
  const w = routine()
  const log = new ReminderLog(root)
  assert.equal(log.take('private.sqlite', w, at).length, 1)
  assert.equal(log.take('private.sqlite', w, at).length, 0)
  log.flush()
  const raw = readFileSync(join(root, 'reminders.json'), 'utf8')
  for (const secret of ['private.sqlite', w.tasks[0].id, w.tasks[0].title])
    assert.ok(!raw.includes(secret))
  const restored = new ReminderLog(root)
  assert.equal(restored.take('private.sqlite', w, at).length, 0)
  assert.equal(restored.take('other.sqlite', w, at).length, 1)
  w.tasks[0].time = '09:05'
  assert.equal(restored.take('private.sqlite', w, at).length, 1)
  assert.equal(
    restored.take('private.sqlite', w, new Date('2027-01-05T09:05:00')).length,
    1,
  )
  restored.flush()
  assert.equal(
    JSON.parse(readFileSync(join(root, 'reminders.json'), 'utf8')).keys.length,
    1,
  )
})
test('专注结束同时发生在主进程和界面时，只发送一次', (t) => {
  const root = temporary(t)
  const log = new ReminderLog(root)
  const w = blankWorkspace()
  w.timer = {
    source: 'study',
    minutes: 25,
    remaining: 1500,
    phase: 'running',
    started: +at - 1500000,
  }
  assert.equal(log.take('one', w, new Date(+at - 1)).length, 0)
  assert.equal(log.take('one', w, at)[0]?.intent.kind, 'focus')
  const done = finishSegment(w, +at + 3000, false)
  const finished = { ...done, last: done.sessions.at(-1) }
  assert.equal(log.take('one', finished, at).length, 0)
  assert.equal(log.take('two', finished, at).length, 1)
  assert.equal(log.take('three', finished, new Date(+at + 86400000)).length, 0)
})

const artifact = Buffer.from('not an executable, isolated release test')
const digest = createHash('sha512').update(artifact).digest('base64')
const filename = 'Tickroom-Studio-Setup-1.1.0.exe'
function manifest() {
  return {
    tag: 'v1.1.0',
    version: '1.1.0',
    path: filename,
    files: [{ url: filename, size: artifact.length, sha512: digest }],
    sha512: digest,
    releaseDate: at.toISOString(),
  }
}
class Engine extends EventEmitter {
  autoDownload = true
  autoInstallOnAppQuit = true
  allowPrerelease = true
  allowDowngrade = true
  disableWebInstaller = false
  logger = null
  downloads = 0
  installs = 0
  candidate = manifest()
  available = true
  path = ''
  token = {
    cancelled: false,
    cancel() {
      this.cancelled = true
    },
  }
  async checkForUpdates() {
    return {
      updateInfo: this.candidate,
      isUpdateAvailable: this.available,
      cancellationToken: this.token,
    }
  }
  async downloadUpdate() {
    this.downloads++
    this.emit('download-progress', { percent: 32.93 })
    return [this.path]
  }
  quitAndInstall(silent: boolean, reopen: boolean) {
    assert.equal(silent, false)
    assert.equal(reopen, true)
    this.installs++
  }
}
test('拒绝降级、预发布、不匹配的标签、外部下载路径与校验缺失的清单', () => {
  const valid = manifest()
  assert.ok(installer(valid, '1.0.9'))
  for (const local of ['1.1.0', '1.2.0', '2.0.0', 'unknown'])
    assert.equal(installer(valid, local), undefined)
  for (const changes of [
    { tag: 'v1.0.0' },
    { version: '1.1.0-rc.1' },
    { path: 'Click.exe' },
    { files: [] },
    { packages: { x64: 'bad' } },
    { sha512: '' },
    ...[
      { url: 'https://example.org/' + filename },
      { size: 0 },
      { sha512: 'bad' },
      { isAdminRightsRequired: true },
    ].map((fields) => ({ files: [{ ...valid.files[0], ...fields }] })),
  ]) {
    assert.equal(installer({ ...valid, ...changes }, '1.0.0'), undefined)
  }
})
test('检查更新、下载、重启分别授权，拒绝安装后保留已下载版本', async (t) => {
  const engine = new Engine()
  const root = temporary(t)
  engine.path = join(root, filename)
  writeFileSync(engine.path, artifact)
  const events: UpdateStatus[] = []
  let allow = false
  const updates = new WindowsUpdates(
    '1.0.0',
    engine as unknown as NsisUpdater,
    () => events.push(updates.status),
    async () => allow,
  )
  assert.ok(
    !engine.autoDownload &&
      !engine.autoInstallOnAppQuit &&
      !engine.allowDowngrade &&
      !engine.allowPrerelease &&
      engine.disableWebInstaller,
  )
  await updates.request('download')
  await updates.request('install')
  await updates.request('check')
  assert.equal(updates.status.phase, 'available')
  assert.equal(engine.downloads, 0)
  await updates.request('install')
  assert.equal(engine.installs, 0)
  await Promise.all([updates.request('download'), updates.request('download')])
  assert.equal(engine.downloads, 1)
  assert.equal(updates.status.phase, 'ready')
  assert.ok(events.some((e) => e.percent === 32))
  await updates.request('install')
  assert.equal(engine.installs, 0)
  assert.equal(updates.status.phase, 'ready')
  allow = true
  await Promise.all([updates.request('install'), updates.request('install')])
  assert.equal(engine.installs, 1)
  assert.equal(updates.status.phase, 'installing')
})
test('下载内容不符、缓存被更改或取消下载，均不得启动安装', async (t) => {
  const root = temporary(t)
  for (const scenario of ['download', 'cache', 'cancel']) {
    const engine = new Engine()
    engine.path = join(root, filename)
    writeFileSync(
      engine.path,
      scenario === 'download' ? Buffer.alloc(artifact.length) : artifact,
    )
    const updates = new WindowsUpdates(
      '1.0.0',
      engine as unknown as NsisUpdater,
      () => {},
      async () => true,
    )
    await updates.request('check')
    const pending = updates.request('download')
    if (scenario === 'cancel') await updates.request('cancel')
    await pending
    if (scenario === 'cache') {
      assert.equal(updates.status.phase, 'ready')
      writeFileSync(engine.path, Buffer.alloc(artifact.length))
    }
    await updates.request('install')
    assert.equal(engine.installs, 0)
    assert.equal(updates.status.phase, scenario === 'cancel' ? 'idle' : 'error')
  }
})
test('无更新、网络异常和开发环境不会触发下载或安装', async () => {
  const engine = new Engine()
  engine.available = false
  const updates = new WindowsUpdates(
    '1.0.0',
    engine as unknown as NsisUpdater,
    () => {},
    async () => true,
  )
  await updates.request('check')
  assert.equal(updates.status.phase, 'current')
  engine.checkForUpdates = async () => {
    throw Error('private error body')
  }
  await updates.request('check')
  assert.equal(updates.status.phase, 'error')
  assert.doesNotMatch(updates.status.message || '', /private/)
  await updates.request('download')
  assert.equal(engine.downloads, 0)
  const local = new WindowsUpdates(
    '1.0.0',
    undefined,
    () => {},
    async () => true,
  )
  await local.request('check')
  assert.equal(local.status.phase, 'unsupported')
  await assert.rejects(local.request('unknown' as never))
})
