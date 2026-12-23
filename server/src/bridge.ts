import { localFiles } from './vaultFiles.ts'
import { fileServer } from './vaultSocket.ts'

// A separate executable with no database, AI, or authentication configuration.
// Only accept the single listening socket passed by the service manager.
if (
  process.platform !== 'linux' ||
  process.env.LISTEN_FDS !== '1' ||
  process.env.LISTEN_PID !== String(process.pid)
) {
  throw Error('The vault bridge requires a systemd socket')
}
const server = fileServer(
  localFiles({
    root: process.env.TICKROOM_OBSIDIAN_ROOT,
    appendRoot: process.env.TICKROOM_OBSIDIAN_APPEND_ROOT,
    digestDirectory: process.env.TICKROOM_OBSIDIAN_DIGEST_DIR,
    directory: process.env.TICKROOM_OBSIDIAN_DIR,
  }),
)
server.listen({ fd: 3 })
process.once('SIGTERM', () => server.close())
