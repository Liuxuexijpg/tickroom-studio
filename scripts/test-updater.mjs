import { build } from 'esbuild'
import { spawnSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import electron from 'electron'

// Launch a disposable older app so the real update client sees the release as new.
// The fixture never runs an installer. The default test uses only loopback.
const base = resolve('desktop-build')
mkdirSync(base, { recursive: true })
const fixture = mkdtempSync(join(base, 'update-test-'))
const profile = mkdtempSync(join(tmpdir(), 'tickroom-updates-'))
const live = process.argv.includes('--live')
try {
  const info = {
    name: 'tickroom-updater-fixture',
    version: '0.0.1',
    main: 'main.cjs',
  }
  writeFileSync(join(fixture, 'package.json'), JSON.stringify(info))
  await build({
    entryPoints: ['scripts/updater-fixture.cjs'],
    bundle: true,
    external: ['electron', 'electron-updater'],
    platform: 'node',
    format: 'cjs',
    outfile: join(fixture, 'main.cjs'),
  })
  const child = spawnSync(
    electron,
    [fixture, '--disable-gpu', ...(live ? ['--live'] : [])],
    {
      windowsHide: true,
      stdio: 'inherit',
      timeout: live ? 1200000 : 110000,
      env: {
        ...process.env,
        TICKROOM_TEST_PROFILE: profile,
        LOCALAPPDATA: profile,
        XDG_CACHE_HOME: profile,
      },
    },
  )
  if (child.error) throw child.error
  if (child.status !== 0) throw Error('更新联测失败，退出码 ' + child.status)
} finally {
  for (const folder of [fixture, profile])
    rmSync(folder, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 200,
    })
}
