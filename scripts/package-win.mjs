import { createRequire } from 'node:module'
import { join, dirname } from 'node:path'
import { readFileSync, existsSync, unlinkSync } from 'node:fs'
import { load } from 'js-yaml'

const require = createRequire(import.meta.url)
const { build, Platform, Arch } = require('electron-builder')
const { getMakeNsisPath } = require('app-builder-lib/out/toolsets/windows.js')
if (process.platform !== 'win32' || process.arch !== 'x64')
  throw Error('请使用 Windows x64 和 64 位 Node.js 构建安装包。')
const config = load(readFileSync('electron-builder.yml', 'utf8'))
// The npm Electron package installs its binary lazily on first use.
require('electron')
const version = JSON.parse(readFileSync('package.json', 'utf8')).devDependencies
  .electron
if (
  readFileSync(join(config.electronDist, 'version'), 'utf8').trim() !== version
)
  throw Error('本地 Electron 与锁定版本不一致，请用 npm ci 重新安装。')

// The NSIS .cmd wrapper re-parses quoted version strings on Windows. Use the
// official bundle's native executable so spaces and Unicode paths survive.
if (!process.env.ELECTRON_BUILDER_NSIS_DIR) {
  const compiler = await getMakeNsisPath(config.toolsets.nsis)
  const folder = join(dirname(compiler.path), 'windows')
  if (!existsSync(join(folder, 'Bin', 'makensis.exe')))
    throw Error('找不到 NSIS 编译器。')
  process.env.ELECTRON_BUILDER_NSIS_DIR = folder
}
config.afterPack = async ({ appOutDir }) => {
  // electronDist points at a complete local runtime including the default Electron demo.
  const demo = join(appOutDir, 'resources', 'default_app.asar')
  if (existsSync(demo)) unlinkSync(demo)
}
await build({
  targets: Platform.WINDOWS.createTarget('nsis', Arch.x64),
  config,
  publish: 'never',
})
