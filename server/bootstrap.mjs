import { randomBytes, createHash } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

if (!process.stdout.isTTY || !process.argv[2]) {
  throw Error(
    '请在私有终端中运行 node server/bootstrap.mjs /安全目录/activation.env',
  )
}
const code = randomBytes(32).toString('hex')
const hash = createHash('sha256').update(code).digest('hex')
const until = Date.now() + 7 * 86400000
writeFileSync(
  resolve(process.argv[2]),
  'ACTIVATION_HASH=' + hash + '\nACTIVATION_UNTIL=' + until + '\n',
  { flag: 'wx', mode: 0o600 },
)
console.log('一次性启用码，仅在个人终端显示，切勿分享或截图。')
console.log(code)
console.log('有效期至 ' + new Date(until).toISOString())
