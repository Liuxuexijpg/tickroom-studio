import { randomBytes, createHash } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

if (!process.stdout.isTTY || !process.argv[2]) {
  throw Error(
    '请在私有终端中运行 node server/bootstrap.mjs /安全目录/activation.env',
  )
}
const [, , file, flag, address] = process.argv
let config = ''
if (flag) {
  if (flag !== '--compose' || !address)
    throw Error('请在 --compose 后填写 HTTPS 根地址。')
  const origin = new URL(address)
  if (origin.protocol !== 'https:' || origin.origin !== address)
    throw Error('地址仅保留 https:// 和主机，端口可选。')
  config = [
    'PUBLIC_ORIGIN=' + origin.origin,
    'POSTGRES_PASSWORD=' + randomBytes(32).toString('hex'),
    'TICKROOM_DB_PASSWORD=' + randomBytes(32).toString('hex'),
    '',
  ].join('\n')
}
const code = randomBytes(32).toString('hex')
const hash = createHash('sha256').update(code).digest('hex')
const until = Date.now() + 7 * 86400000
writeFileSync(
  resolve(file),
  config +
    'TICKROOM_AI_SECRET=' +
    randomBytes(32).toString('hex') +
    '\n' +
    'ACTIVATION_HASH=' +
    hash +
    '\nACTIVATION_UNTIL=' +
    until +
    '\n',
  { flag: 'wx', mode: 0o600 },
)
console.log('一次性启用码，仅在个人终端显示，切勿分享或截图。')
console.log(code)
console.log('有效期至 ' + new Date(until).toISOString())
