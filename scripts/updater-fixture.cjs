const { app } = require('electron')
const { NsisUpdater } = require('electron-updater')
const { createServer } = require('node:http')
const { readFileSync, createReadStream, statSync } = require('node:fs')
const { join, resolve } = require('node:path')
const { once } = require('node:events')
const assert = require('node:assert/strict')
const { WindowsUpdates, repository } = require('../desktop/updates.ts')

const root = process.env.TICKROOM_TEST_PROFILE
const release = resolve('release')
const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const name = 'Tickroom-Studio-Setup-' + version + '.exe'
const path = join(release, name)
const tag = 'v' + version
const live = process.argv.includes('--live')
const prefix = '/' + repository.owner + '/' + repository.repo + '/releases'
let requested = 0,
  server
app.setPath('userData', root)
async function mockGitHub(engine) {
  server = createServer((req, res) => {
    if (req.url !== '/' + name) return res.writeHead(404).end()
    requested++
    res.writeHead(200, {
      'content-type': 'application/octet-stream',
      'content-length': statSync(path).size,
    })
    createReadStream(path).pipe(res)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const net = engine.httpExecutor
  net.request = async ({ hostname, path }) => {
    assert.equal(hostname, 'github.com')
    const endpoint = path.split('?')[0]
    if (endpoint === prefix + '.atom')
      return (
        '<feed><entry><link href="https://github.com' +
        prefix +
        '/tag/' +
        tag +
        '"/><title>Test</title><content>Updates</content></entry></feed>'
      )
    if (endpoint === prefix + '/latest')
      return JSON.stringify({ tag_name: tag })
    assert.equal(endpoint, prefix + '/download/' + tag + '/latest.yml')
    return readFileSync(join(release, 'latest.yml'), 'utf8')
  }
  const download = net.download.bind(net)
  net.download = (url, ...args) => {
    assert.equal(
      url.href,
      'https://github.com' + prefix + '/download/' + tag + '/' + name,
    )
    return download(
      new URL('http://127.0.0.1:' + server.address().port + '/' + name),
      ...args,
    )
  }
}

app
  .whenReady()
  .then(async () => {
    const engine = new NsisUpdater()
    assert.equal(app.getVersion(), '0.0.1')
    assert.equal(engine.app.baseCachePath, root)
    engine.updateConfigPath = join(
      release,
      'win-unpacked',
      'resources',
      'app-update.yml',
    )
    engine.forceDevUpdateConfig = true
    engine.disableDifferentialDownload = true
    engine.setFeedURL({ provider: 'github', ...repository })
    let installs = 0,
      confirmed = false
    engine.quitAndInstall = () => {
      installs++
    }
    if (!live) await mockGitHub(engine)
    engine.on('error', (err) =>
      console.error('Update client:', err.code || err.message.slice(0, 180)),
    )
    const service = new WindowsUpdates(
      app.getVersion(),
      engine,
      () => {},
      async () => confirmed,
    )
    await service.request('check')
    assert.equal(
      service.status.phase,
      'available',
      JSON.stringify(service.status),
    )
    assert.equal(service.status.version, version)
    assert.equal(requested, 0)
    assert.equal(engine.autoDownload, false)
    assert.equal(engine.autoInstallOnAppQuit, false)
    await service.request('download')
    assert.equal(service.status.phase, 'ready', JSON.stringify(service.status))
    if (!live) assert.equal(requested, 1)
    assert.equal(installs, 0)
    await service.request('install')
    assert.equal(installs, 0)
    confirmed = true
    await service.request('install')
    assert.equal(installs, 1)
    console.log(
      'Verified real NSIS updater with ' +
        (live ? 'GitHub' : 'loopback') +
        ' release, checksums and explicit consent. No installation performed.',
    )
    server?.close()
    app.quit()
  })
  .catch((err) => {
    console.error(err.message.slice(0, 380))
    app.exit(1)
  })
