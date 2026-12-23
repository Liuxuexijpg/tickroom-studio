import { randomUUID } from 'node:crypto'
import { link, open, unlink } from 'node:fs/promises'
import { join, basename } from 'node:path'
import { noteDirectory, readExisting } from '../../shared/insightFiles.ts'
import { directory } from '../../shared/vaultAccess.ts'
import {
  digestReport,
  digestMarkdown,
  digestDetailPath,
  type DigestReport,
} from '../../src/domain/learningDigest.ts'

export type ArchiveReceipt =
  { status: 'written'; file: string } | { status: 'conflict' | 'unavailable' }

// Only create new notes in a directory selected by the host. No browser-supplied
// file paths, no update or remove operation. A retry may follow a lost receipt.
export async function saveDigest(
  root: string | undefined,
  input: DigestReport,
): Promise<ArchiveReceipt> {
  if (!root) return { status: 'unavailable' }
  try {
    const report = digestReport.parse(input)
    const file = digestDetailPath(report)
    const content = digestMarkdown(report)
    return await directory(
      await noteDirectory(root),
      async (dir): Promise<ArchiveReceipt> => {
        const path = join(dir, basename(file))
        const temp = join(dir, '.syncthing.tickroom-' + randomUUID() + '.tmp')
        const fd = await open(temp, 'wx', 0o600)
        try {
          try {
            await fd.writeFile(content, 'utf8')
            await fd.sync()
          } finally {
            await fd.close()
          }
          try {
            await link(temp, path)
          } catch (e) {
            if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e
            const previous = await readExisting(path).catch(() => undefined)
            if (
              !previous ||
              !previous.raw.replace(/\r\n/g, '\n').startsWith(content.trimEnd())
            )
              return { status: 'conflict' }
          }
          return { status: 'written', file }
        } finally {
          await unlink(temp).catch(() => {})
        }
      },
    )
  } catch {
    return { status: 'unavailable' }
  }
}
