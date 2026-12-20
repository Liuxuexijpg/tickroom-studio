// Uses its own temporary Compose project, volumes, loopback port, activation code and database.
// No access to existing workspaces or cloud services is required.
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:net'
import { request } from 'node:http'
import { once } from 'node:events'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'

const docker = (...args) =>
  execFileSync('docker', args, { encoding: 'utf8', timeout: 30000 }).trim()
const endpoint =
  process.env.DOCKER_HOST ||
  docker('context', 'inspect', '--format', '{{.Endpoints.docker.Host}}')
assert.match(endpoint, /^(unix|npipe):\/\//, 'Use a local Docker Engine')
const project = 'tickroom-check-' + randomBytes(8).toString('hex')
const server = createServer()
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const port = server.address().port
server.close()
await once(server, 'close')
const token = () => randomBytes(32).toString('hex')
const code = token(),
  password = token(),
  origin = 'https://demo.invalid'
const env = {
  ...process.env,
  TICKROOM_PORT: String(port),
  TICKROOM_AI_SECRET: token(),
  TICKROOM_TIME_ZONE: 'Etc/GMT+12',
  PUBLIC_ORIGIN: origin,
  POSTGRES_PASSWORD: token(),
  TICKROOM_DB_PASSWORD: token(),
  ACTIVATION_HASH: createHash('sha256').update(code).digest('hex'),
  ACTIVATION_UNTIL: String(Date.now() + 900000),
}
const compose = (...args) =>
  execFileSync(
    'docker',
    ['compose', '-p', project, '-f', 'compose.yaml', ...args],
    {
      env,
      timeout: 480000,
      encoding: 'utf8',
      maxBuffer: 4 * 1024 * 1024,
    },
  ).trim()
const sql = (database, query) =>
  compose(
    'exec',
    '-T',
    'db',
    'psql',
    '-X',
    '-v',
    'ON_ERROR_STOP=1',
    '-At',
    '-U',
    'postgres',
    '-d',
    database,
    '-c',
    query,
  )
let cookie = ''
async function api(path, method = 'GET', data, status = 200) {
  const req = request({
    hostname: '127.0.0.1',
    agent: false,
    port,
    path: '/api/' + path,
    method,
    headers: {
      Host: 'demo.invalid',
      Origin: origin,
      'X-Tickroom': '1',
      'Content-Type': 'application/json',
      cookie,
    },
  })
  req.setTimeout(10000, () => req.destroy(Error('timeout')))
  const promise = once(req, 'response')
  req.end(data ? JSON.stringify(data) : undefined)
  const [res] = await promise
  let raw = ''
  for await (const chunk of res) raw += chunk
  assert.equal(res.statusCode, status, path)
  if (res.headers['set-cookie'])
    cookie = res.headers['set-cookie'][0].split(';')[0]
  return raw ? JSON.parse(raw) : undefined
}
async function archive(previous = '') {
  for (let n = 0; n < 48; n++) {
    const { state, day } = await api('archives')
    assert.notEqual(state, 'error', 'check the private volume and pg_dump')
    if (state === 'ready' && day && day > previous) return day
    await delay(250)
  }
  throw Error('Daily archive not ready')
}
assert.equal(
  docker(
    'volume',
    'ls',
    '-q',
    '--filter',
    'label=com.docker.compose.project=' + project,
  ),
  '',
)
assert.equal(compose('ps', '-aq'), '')
try {
  console.log('Starting temporary Compose project')
  compose('up', '-d', '--build', '--wait', '--wait-timeout', '90')
  const serverMajor = Number(sql('tickroom', 'SHOW server_version_num'))
  for (const binary of ['pg_dump', 'pg_restore']) {
    const client = compose('exec', '-T', 'app', binary, '--version')
    assert.equal(
      Number(client.match(/PostgreSQL\)\s+(\d+)/)?.[1]),
      Math.trunc(serverMajor / 10000),
    )
  }
  await api('family', 'GET', undefined, 401)
  assert.equal((await api('session')).setup, true)
  assert.equal(
    sql(
      'tickroom',
      "SELECT rolsuper OR rolcreaterole OR rolcreatedb FROM pg_roles WHERE rolname='tickroom'",
    ),
    'f',
  )
  await api('login', 'POST', { name: 'qaowner', password, code })
  const first = await archive()
  const saved = await api('ai', 'PATCH', {
    kind: 'save',
    expected: null,
    model: 'deepseek-flash',
    key: token(),
  })
  assert.ok(saved.revision)
  assert.equal(saved.key, undefined)
  console.log('Verified login and first database backup')
  const fields = { type: 'map', field: 'notes', id: '临时记录', value: '手记' }
  for (const revision of [0, 1])
    await api('workspace', 'PATCH', {
      revision,
      operation: randomUUID(),
      patch: [{ ...fields, value: '第' + revision + '条' }],
    })
  await api('feedback', 'PATCH', {
    kind: 'create',
    title: '测试意见',
    description: '仅用于恢复测试',
    type: 'idea',
    area: '测试',
    priority: 'medium',
    revision: 0,
  })
  await api('family', 'PATCH', {
    kind: 'create',
    name: '测试空间',
    alias: '甲',
  })
  await api('family/invite', 'POST', {})
  assert.equal((await api('snapshots')).length, 1)
  const { stamp } = await api('family')
  assert(stamp)
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      await api('workspace?after=2', 'GET', undefined, 204)
      await api('family?after=' + stamp, 'GET', undefined, 204)
    }),
  )
  console.log(
    'Unchanged personal and family views return no bodies across six concurrent reads',
  )
  // Advance only the disposable app's calendar. The host clock never changes.
  env.TICKROOM_TIME_ZONE = 'Pacific/Kiritimati'
  compose('up', '--no-build', '-d', '--wait', '--wait-timeout', '90')
  for (let n = 0; n < 10; n++) {
    try {
      await api('session')
      break
    } catch (e) {
      if (n === 9) throw e
      await delay(250)
    }
  }
  assert.equal((await api('workspace')).revision, 2)
  assert.deepEqual(await api('ai'), saved)
  const second = await archive(first)
  console.log('Restoring the second verified backup into a new empty database')
  compose(
    'exec',
    '-T',
    'db',
    'createdb',
    '-U',
    'postgres',
    '-O',
    'tickroom',
    'restore_check',
  )
  const file = '/var/lib/tickroom/archives/tickroom-auto-' + second + '.dump'
  assert.equal(compose('exec', '-T', 'app', 'stat', '-c', '%a', file), '600')
  compose(
    'exec',
    '-T',
    'app',
    'pg_restore',
    '--no-owner',
    '--exit-on-error',
    '--no-privileges',
    '-d',
    'restore_check',
    file,
  )
  for (const name of [
    'accounts',
    'workspaces',
    'workspace_snapshots',
    'feedback_books',
    'family_space',
    'logins',
    'family_invites',
    'ai_connections',
  ]) {
    const excluded = ['logins', 'family_invites', 'ai_connections'].includes(
      name,
    )
    assert.equal(
      sql('restore_check', 'SELECT COUNT(*) FROM ' + name),
      excluded ? '0' : '1',
      name,
    )
  }
  assert.equal(sql('restore_check', 'SELECT revision FROM workspaces'), '2')
  console.log(
    'Compose check passed. Database role restricted, private tables restored, sessions, invitations and saved model keys excluded.',
  )
} finally {
  compose('down', '--volumes', '--rmi', 'local', '--timeout', '12')
}
