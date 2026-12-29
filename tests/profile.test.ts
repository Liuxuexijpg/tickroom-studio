import test from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { desktopProfile } from '../desktop/profile.ts'
import { LocalStorage } from '../desktop/locations.ts'
import { DevicePreferences } from '../desktop/preferences.ts'
import { blankWorkspace } from '../src/domain/seed.ts'

test('安装版和本机源码入口沿用同一工作区及自选目录，开发测试沿用旧 Dev 目录', (t) => {
  const appData = realpathSync.native(
    mkdtempSync(join(tmpdir(), 'tickroom-profiles-')),
  )
  t.after(() =>
    rmSync(appData, { recursive: true, force: true, maxRetries: 5 }),
  )
  const daily = desktopProfile({ appData, packaged: true, argv: [] })
  const source = desktopProfile({ appData, packaged: false, argv: ['.'] })
  const dev = desktopProfile({
    appData,
    packaged: false,
    argv: ['.', '--tickroom-dev'],
  })
  assert.deepEqual(daily, source)
  assert.equal(daily.directory, join(appData, 'Tickroom Studio'))
  assert.equal(dev.directory, join(appData, 'Tickroom Studio Dev'))
  assert.ok(dev.development && !dev.isolated)
  const database = join(appData, '自定义资料')
  const vault = join(appData, '笔记')
  mkdirSync(database)
  mkdirSync(vault)
  const fromInstaller = new LocalStorage(daily.directory)
  try {
    fromInstaller.changeDatabase(database, false)
    fromInstaller.chooseVault(vault)
    fromInstaller.setArchive('工作/日报', true)
    fromInstaller.db.save(0, blankWorkspace())
    new DevicePreferences(daily.directory).change('autoCheck', false)
  } finally {
    fromInstaller.db.close()
  }
  const fromSource = new LocalStorage(source.directory)
  const scratch = new LocalStorage(dev.directory)
  try {
    assert.equal(fromSource.db.file, join(database, 'tickroom.sqlite'))
    assert.equal(fromSource.db.load().revision, 1)
    assert.equal(fromSource.info('test').vaultRoot, vault)
    assert.equal(fromSource.info('test').reportFolder, '工作/日报')
    assert.equal(fromSource.info('test').autoArchive, true)
    assert.equal(new DevicePreferences(source.directory).value.autoCheck, false)
    assert.equal(scratch.db.load().data, null)
    assert.equal(scratch.info('test').vaultRoot, '')
    assert.equal(new DevicePreferences(dev.directory).value.autoCheck, true)
    fromSource.db.save(1, blankWorkspace())
    assert.equal(scratch.db.load().data, null)
  } finally {
    fromSource.db.close()
    scratch.db.close()
  }
  const again = new LocalStorage(daily.directory)
  try {
    assert.equal(again.db.load().revision, 2)
  } finally {
    again.db.close()
  }
})

test('拒绝把数据库或 Obsidian 库选在程序目录内，防止卸载误删', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'tickroom-install-'))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }))
  const program = join(root, '应用')
  const child = join(program, '资料')
  mkdirSync(join(program, 'resources'), { recursive: true })
  mkdirSync(child)
  writeFileSync(join(program, 'Tickroom Studio.exe'), '')
  writeFileSync(join(program, 'resources', 'app.asar'), '')
  const store = new LocalStorage(join(root, 'profile'))
  try {
    assert.throws(() => store.changeDatabase(program, false), /安装目录以外/)
    assert.throws(() => store.changeDatabase(child, false), /安装目录以外/)
    assert.throws(() => store.chooseVault(child), /安装目录以外/)
    assert.equal(store.info('test').vaultRoot, '')
    assert.equal(store.db.file, store.defaultDatabase)
  } finally {
    store.db.close()
  }
})

test('安装版忽略源码专用参数，打包自检只用进程新建的临时目录', () => {
  const appData = tmpdir()
  const options = {
    appData,
    packaged: true,
    argv: ['--tickroom-dev'],
    testProfile: join(appData, 'fake-profile'),
  }
  assert.deepEqual(desktopProfile(options), {
    directory: join(appData, 'Tickroom Studio'),
    development: false,
    isolated: false,
  })
  const selfTestDirectory = join(appData, 'self-test')
  assert.deepEqual(desktopProfile({ ...options, selfTestDirectory }), {
    directory: selfTestDirectory,
    development: false,
    isolated: true,
  })
  const fixture = desktopProfile({ ...options, packaged: false })
  assert.equal(fixture.directory, join(options.testProfile, 'dev'))
  assert.ok(fixture.isolated)
})
