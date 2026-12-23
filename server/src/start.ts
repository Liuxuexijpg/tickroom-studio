import { dailyArchives } from './archives.ts'
import { Pool } from 'pg'
import { resolve } from 'node:path'
import { createApp } from './app.ts'

async function start() {
  const db = new Pool({
    max: 5,
    connectionTimeoutMillis: 5000,
    statement_timeout: 10000,
  })
  db.on('error', () => console.error('Database connection interrupted'))
  const app = await createApp({
    db,
    archives: dailyArchives(db, {
      directory: process.env.TICKROOM_BACKUP_DIR,
      bin: process.env.TICKROOM_PG_BIN,
      libs: process.env.TICKROOM_PG_LIB,
      timeZone: process.env.TICKROOM_TIME_ZONE,
    }),
    obsidian: {
      root: process.env.TICKROOM_OBSIDIAN_ROOT,
      appendRoot: process.env.TICKROOM_OBSIDIAN_APPEND_ROOT,
      digestDirectory: process.env.TICKROOM_OBSIDIAN_DIGEST_DIR,
      directory: process.env.TICKROOM_OBSIDIAN_DIR,
      socket: process.env.TICKROOM_OBSIDIAN_SOCKET,
      vault: process.env.TICKROOM_OBSIDIAN_VAULT,
    },
    digests: { zone: process.env.TICKROOM_TIME_ZONE, scheduled: true },
    ai: { master: process.env.TICKROOM_AI_SECRET },
    origin: process.env.PUBLIC_ORIGIN || '',
    root: resolve(process.env.TICKROOM_WEB || 'web'),
    activationHash: process.env.ACTIVATION_HASH,
    expires: Number(process.env.ACTIVATION_UNTIL),
  })
  for (const signal of ['SIGTERM', 'SIGINT'])
    process.once(signal, async () => {
      await app.close()
      await db.end()
    })
  await app.listen({
    host: process.env.TICKROOM_BIND || '127.0.0.1',
    port: Number(process.env.PORT || 17840),
  })
  console.log('Tickroom cloud ready')
}
start().catch((err) => {
  console.error('Startup failed', err.code || err.name)
  process.exit(1)
})
