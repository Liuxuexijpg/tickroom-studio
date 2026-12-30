import {
  checkLabel,
  checkVersion,
  type CheckReply,
} from '../../src/domain/checkLines.ts'
import { lstat, readdir } from 'node:fs/promises'
import { digestReport } from '../../src/domain/learningDigest.ts'
import { saveDigest, type ArchiveReceipt } from './digestArchive.ts'
import { join } from 'node:path'
import {
  directory,
  rootPath,
  withNote,
  vaultCheckbox,
  previewNote,
  appendNote,
} from '../../shared/vaultAccess.ts'
import {
  validPart,
  relativeMarkdown,
  appendRequest,
  type AppendPreview,
} from '../../src/domain/insightArchive.ts'
export { relativeMarkdown } from '../../src/domain/insightArchive.ts'
import { z } from 'zod'
import { insightSchema } from '../../src/domain/backup.ts'
import {
  type NoteList,
  type NoteResult,
  type NoteText,
} from '../../src/domain/insightArchive.ts'
import { insightFile, noteDirectory } from '../../shared/insightFiles.ts'

export type VaultPaths = {
  root?: string
  directory?: string
  appendRoot?: string
  digestDirectory?: string
}
export type Access = {
  canBrowse: boolean
  canWrite: boolean
  canAppend?: boolean
  canDigest?: boolean
}
export const fileRequest = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('info') }),
  z.strictObject({ kind: z.literal('digest'), report: digestReport }),
  z.strictObject({ kind: z.literal('list') }),
  z.strictObject({ kind: z.literal('preview'), file: relativeMarkdown }),
  z.strictObject({
    kind: z.literal('append'),
    file: relativeMarkdown,
    version: appendRequest.shape.version,
    item: insightSchema,
  }),
  z.strictObject({ kind: z.literal('read'), file: relativeMarkdown }),
  z.strictObject({
    kind: z.literal('checkbox'),
    file: relativeMarkdown,
    title: checkLabel,
    done: z.boolean(),
    version: checkVersion.optional(),
  }),
  z.strictObject({
    kind: z.literal('note'),
    item: insightSchema,
    write: z.boolean(),
  }),
])
export type FileRequest = z.infer<typeof fileRequest>
export type FileResponse = {
  info: Access
  digest: ArchiveReceipt
  list: NoteList
  read: NoteText
  checkbox: CheckReply
  preview: AppendPreview
  append: NoteResult
  note: NoteResult
}
export type FileCall = <R extends FileRequest>(
  r: R,
) => Promise<FileResponse[R['kind']]>

async function list(root: string): Promise<NoteList> {
  const files: string[] = []
  let visited = 0,
    bytes = 0,
    truncated = false
  async function walk(
    path: string,
    prefix: string,
    depth: number,
  ): Promise<void> {
    if (depth > 24) {
      truncated = true
      return
    }
    await directory(path, async (dir) => {
      for (const entry of await readdir(dir, { withFileTypes: true })) {
        if (++visited > 20000 || files.length >= 5000 || bytes >= 2_000_000) {
          truncated = true
          break
        }
        if (!validPart(entry.name) || entry.isSymbolicLink()) continue
        const file = prefix + entry.name
        const here = join(dir, entry.name)
        if (file.length > 1024) {
          truncated = true
          continue
        }
        if (entry.isDirectory()) {
          await walk(here, file + '/', depth + 1).catch(() => {
            truncated = true
          })
        } else if (entry.isFile() && /\.md$/i.test(file)) {
          const stat = await lstat(here).catch(() => undefined)
          if (!stat?.isFile() || stat.nlink !== 1) continue
          files.push(file)
          bytes += Buffer.byteLength(file)
        }
      }
    })
  }
  await walk(root, '', 0)
  return {
    files: files.sort(new Intl.Collator('zh-CN', { numeric: true }).compare),
    truncated,
  }
}
// An optional writable bind must point to the same vault as the read-only index.
async function appendAccess(root?: string, appendRoot?: string) {
  const readable = await rootPath(root),
    writable = await rootPath(appendRoot)
  const a = await lstat(readable),
    b = await lstat(writable)
  if (a.dev !== b.dev || a.ino !== b.ino) throw Error('Vault mismatch')
  return writable
}
export function localFiles({
  root,
  directory: output,
  appendRoot,
  digestDirectory,
}: VaultPaths): FileCall {
  async function call(r: FileRequest) {
    switch (r.kind) {
      case 'digest':
        return saveDigest(digestDirectory, r.report)
      case 'info':
        return {
          ...(digestDirectory &&
          (await noteDirectory(digestDirectory).then(
            () => true,
            () => false,
          ))
            ? { canDigest: true }
            : {}),
          ...(appendRoot &&
          (await appendAccess(root, appendRoot).then(
            () => true,
            () => false,
          ))
            ? { canAppend: true }
            : {}),
          canBrowse: await rootPath(root).then(
            () => true,
            () => false,
          ),
          canWrite:
            !!output &&
            (await noteDirectory(output).then(
              () => true,
              () => false,
            )),
        }
      case 'list':
        return list(await rootPath(root))
      case 'read':
        return withNote(await rootPath(root), r.file, async (_, result) => ({
          body: result.raw.replace(/^\uFEFF/, ''),
          modified: result.stat.mtimeMs,
        }))
      case 'checkbox':
        return vaultCheckbox(
          await appendAccess(root, appendRoot),
          r.file,
          r.title,
          r.done,
          r.version,
        )
      case 'preview':
        return previewNote(await appendAccess(root, appendRoot), r.file)
      case 'append':
        return appendNote(
          await appendAccess(root, appendRoot),
          r.file,
          r.version,
          r.item,
        )
      case 'note':
        if (!output) throw Error('No output')
        return insightFile(output, r.item, r.write)
    }
  }
  return call as FileCall
}
