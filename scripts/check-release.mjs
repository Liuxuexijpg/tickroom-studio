import {
  readFileSync,
  writeFileSync,
  statSync,
  existsSync,
  createReadStream,
} from 'node:fs'
import { createHash } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import { resolve, join } from 'node:path'
import { spawnSync, execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { getPath7za } from 'app-builder-lib/out/toolsets/7zip.js'
import { strict as assert } from 'node:assert'
import { load } from 'js-yaml'
import { listPackage, extractFile } from '@electron/asar'

const root = resolve('release')
const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const file = 'Tickroom-Studio-Setup-' + version + '.exe'
const block = file + '.blockmap'
const yaml = 'latest.yml'
const assets = [file, block, yaml]
const manifest = load(readFileSync(join(root, yaml), 'utf8'))
const resources = join(root, 'win-unpacked', 'resources')
const feed = load(readFileSync(join(resources, 'app-update.yml'), 'utf8'))
assert.equal(feed.provider, 'github')
assert.equal(feed.owner, 'Liuxuexijpg')
assert.equal(feed.repo, 'tickroom-studio')
assert.equal(feed.host, undefined)
assert.equal(manifest.version, version)
assert.equal(manifest.path, file)
assert.equal(manifest.files.length, 1)
assert.equal(manifest.files[0].url, file)
assert.equal(manifest.files[0].size, statSync(join(root, file)).size)
async function hash(name, algorithm, encoding) {
  const digest = createHash(algorithm)
  for await (const piece of createReadStream(join(root, name)))
    digest.update(piece)
  return digest.digest(encoding)
}
assert.equal(manifest.sha512, await hash(file, 'sha512', 'base64'))
assert.equal(manifest.files[0].sha512, manifest.sha512)
const chunks = JSON.parse(gunzipSync(readFileSync(join(root, block))))
assert.ok(chunks.files.length)
assert.equal(
  chunks.files.flatMap((row) => row.sizes).reduce((s, n) => s + n, 0),
  manifest.files[0].size,
)
assert.ok(!existsSync(join(resources, 'default_app.asar')))
const helper = join(resources, 'tickroom-foreground.exe')
assert.ok(
  readFileSync(helper).equals(
    readFileSync('desktop-build/tickroom-foreground.exe'),
  ),
)
assert.equal(
  execFileSync(helper, [], {
    input: 'ping\n',
    encoding: 'utf8',
    timeout: 7000,
    windowsHide: true,
  }).trim(),
  'ready',
)
const archive = join(resources, 'app.asar')
const files = listPackage(archive).map((name) =>
  name.replaceAll('\\', '/').replace(/^\//, ''),
)
const pkg = JSON.parse(extractFile(archive, 'package.json'))
assert.equal(pkg.version, version)
assert.equal(pkg.main, 'desktop-build/main.cjs')
for (const entry of [
  pkg.main,
  'desktop-build/preload.cjs',
  'desktop-build/cloud-inbox.cjs',
  'desktop-build/journal-worker.cjs',
  'desktop-build/agent-bridge.cjs',
  'desktop-build/widget-preload.cjs',
  'desktop-build/shelf-preload.cjs',
  'desktop-build/web/shelf.html',
  'desktop-build/web/assets/shelf.js',
  'desktop-build/web/assets/shelf.css',
  'desktop-build/web/assets/shelf-pdf.js',
  'desktop-build/web/assets/shelf-worker.js',
  'desktop-build/web/licenses/Project-files.txt',
  'desktop-build/dock-preload.cjs',
  'desktop-build/web/dock.html',
  'desktop-build/web/assets/dock.js',
  'desktop-build/web/assets/dock.css',
  'desktop-build/web/capsule.html',
  'desktop-build/web/assets/capsule.js',
  'desktop-build/web/assets/capsule.css',
  'desktop-build/web/index.html',
  'node_modules/electron-updater/package.json',
  'LICENSE',
  'build/icon.ico',
  'build/tray.png',
])
  assert.ok(files.includes(entry), 'Missing ' + entry)
for (const name of files) {
  assert.doesNotMatch(
    name,
    /(^|\/)(?:\.env(?:\.|$)|\.git\/|locations\.json$|desktop\.json$|reminders\.json$|assistants\.json$|floating\.json$|app-time\.json$|tickroom-(?:codex|workbuddy)\.json$|feedback\.json|[^/]+\.dump$)|\.(?:sqlite|db)(?:-shm|-wal)?$|\.(?:pem|key|p12|pfx)$/i,
  )
  if (name === 'node_modules' || name.startsWith('node_modules/')) continue
  assert.match(
    name,
    /^(?:desktop-build(?:\/(?:main\.cjs|preload\.cjs|journal-worker\.cjs|agent-bridge\.cjs|widget-preload\.cjs|dock-preload\.cjs|shelf-preload\.cjs|cloud-inbox\.cjs|web(?:\/(?:index\.html|capsule\.html|dock\.html|shelf\.html|hourglass\.svg|licenses(?:\/(?:Geist(?:-Mono)?|Project-files)\.txt)?|assets(?:\/[\w.-]+\.(?:woff2|css|js))?))?))?|package\.json|LICENSE|build(?:\/(?:tray\.png|icon\.ico))?)$/,
  )
  if (/\.(?:js|cjs|html|css|json)$/.test(name)) {
    const text = extractFile(archive, join(...name.split('/'))).toString('utf8')
    if (
      /(?:[a-z]:[\\\/]+Users[\\\/]+|github_pat_[A-Za-z0-9_]{25,}|ghp_[a-zA-Z0-9]{20,}|-----BEGIN [^\n]+PRIVATE KEY-----)/i.test(
        text,
      )
    )
      throw Error('检测到可能的本机路径或凭证，请检查 ' + name)
  }
}
const output = []
for (const name of assets)
  output.push((await hash(name, 'sha256', 'hex')) + '  ' + name)
const sums = join(root, 'SHA256SUMS.txt')
const contents = output.join('\n') + '\n'
if (process.argv.includes('--write')) writeFileSync(sums, contents)
else assert.equal(readFileSync(sums, 'utf8'), contents)
console.log(
  'Verified packaged code, update feed, manifest, block map and SHA-256 sums for ' +
    version,
)
async function verifyPayload() {
  // Inspect the actual NSIS payload without changing Windows, shortcuts or the registry.
  const data = readFileSync(join(root, file))
  assert.equal(data.subarray(0, 2).toString(), 'MZ')
  const header = Buffer.from('377abcaf271c', 'hex')
  let start = -1,
    end = -1
  while ((start = data.indexOf(header, start + 1)) !== -1) {
    const length =
      32 +
      Number(data.readBigUInt64LE(start + 12)) +
      Number(data.readBigUInt64LE(start + 20))
    if (length > data.length / 2 && length <= data.length - start) {
      end = start + length
      break
    }
  }
  assert.ok(start >= 0 && end > start, '无法定位 Windows 应用包。')
  const zip = await getPath7za()
  const tmp = mkdtempSync(join(tmpdir(), 'tickroom-payload-'))
  try {
    const payload = join(tmp, 'application.7z')
    writeFileSync(payload, data.subarray(start, end), { flag: 'wx' })
    execFileSync(zip, ['t', '-bd', payload], { windowsHide: true })
    for (const key of [
      'resources/app.asar',
      'resources/app-update.yml',
      'resources/tickroom-foreground.exe',
      'Tickroom Studio.exe',
    ]) {
      const packed = execFileSync(
        zip,
        ['e', '-so', payload, join(...key.split('/'))],
        { windowsHide: true, maxBuffer: 320 * 1024 * 1024 },
      )
      assert.ok(
        packed.equals(readFileSync(join(root, 'win-unpacked', key))),
        '安装器内容与测试产物不同 · ' + key,
      )
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true, maxRetries: 3 })
  }
  console.log(
    'Verified embedded Windows runtime, app.asar, updater feed and archive integrity.',
  )
}
if (process.argv.includes('--launch')) {
  await verifyPayload()
  const args = ['--tickroom-self-test', '--disable-gpu']
  if (process.argv.includes('--check-release')) args.push('--check-release')
  const result = spawnSync(
    join(root, 'win-unpacked', 'Tickroom Studio.exe'),
    args,
    { windowsHide: true, timeout: 105000, encoding: 'utf8' },
  )
  if (result.error) throw result.error
  assert.equal(
    result.status,
    0,
    'Windows self-test failed, code ' + result.status,
  )
  console.log(
    'Windows isolated startup, preload, MCP grant and revocation, SQLite and direct workspace startup passed.',
  )
}
