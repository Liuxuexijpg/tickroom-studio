import { checkRequest, type CheckReply } from '../../src/domain/checkLines.ts'
import { z } from 'zod'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import {
  insightFolder,
  inspectRequest,
  previewRequest,
  appendRequest,
  matchesAppend,
  type NoteReceipt,
  type NoteConnection,
} from '../../src/domain/insightArchive.ts'
import { validVault } from '../../src/domain/obsidian.ts'
import type { Identity, repository } from './data.ts'
import { relativeMarkdown, localFiles, type VaultPaths } from './vaultFiles.ts'
import { socketFiles } from './vaultSocket.ts'

export type ObsidianOptions = VaultPaths & { socket?: string; vault?: string }
type Target = Pick<NoteReceipt, 'id' | 'request'>

export function obsidianApi(
  app: FastifyInstance,
  signedIn: (req: FastifyRequest) => Promise<Identity | undefined>,
  data: ReturnType<typeof repository>,
  options: ObsidianOptions = {},
) {
  const { socket, vault, root, directory } = options
  const configured = !!(socket || root || directory)
  const files = socket ? socketFiles(socket) : localFiles(options)
  let queue: Promise<void> = Promise.resolve()

  // Re-check the actual saved record in order, including the request nonce.
  // A browser never supplies an export path or replacement file contents.
  function run(targets: Target[], write: boolean): Promise<NoteReceipt[]> {
    const job = queue.then(async () => {
      const snapshot = await data.load(1, -1)
      const records = new Map(
        snapshot?.data.insights?.map((item) => [item.id, item]),
      )
      const receipts: NoteReceipt[] = []
      for (const { id, request } of targets) {
        const item = records.get(id)
        if (!item?.obsidian?.enabled || item.obsidian.request !== request) {
          receipts.push({ id, request, result: { status: 'changed' } })
          continue
        }
        // Omit the image and any cross-workspace pointers even on local IPC.
        const content = {
          ...item,
          projectId: undefined,
          taskId: undefined,
          note: undefined,
          picture: undefined,
        }
        const result = await files({
          kind: 'note',
          item: content,
          write,
        }).catch(() => ({ status: 'unavailable' }) as const)
        receipts.push({ id, request, result })
        if (result.status === 'unavailable') break
      }
      return receipts
    })
    queue = job.then(
      () => {},
      () => {},
    )
    return job
  }

  app.register(async (scoped) => {
    scoped.addHook('preHandler', async (req, res) => {
      const account = await signedIn(req)
      if (!account) return res.code(401).send({})
      if (account.id !== 1) return res.code(403).send({})
    })
    scoped.get('/api/obsidian', async (): Promise<NoteConnection> => {
      const access = configured
        ? await files({ kind: 'info' }).catch(() => undefined)
        : undefined
      return {
        configured,
        available: !!(access?.canBrowse || access?.canWrite),
        canWrite: !!access?.canWrite,
        ...(access?.canAppend ? { canAppend: true } : {}),
        canBrowse: !!access?.canBrowse,
        folder: insightFolder,
        vault: vault && validVault(vault) ? vault : undefined,
      }
    })
    scoped.get('/api/obsidian/files', async (_req, res) => {
      if (!configured) return res.code(404).send({})
      return files({ kind: 'list' }).catch(() => res.code(503).send({}))
    })
    scoped.post('/api/obsidian/read', { bodyLimit: 8192 }, async (req, res) => {
      const parsed = z
        .strictObject({ file: relativeMarkdown })
        .safeParse(req.body)
      if (!parsed.success) return res.code(422).send({})
      if (!configured) return res.code(404).send({})
      return files({ kind: 'read', file: parsed.data.file }).catch(() =>
        res.code(404).send({}),
      )
    })
    scoped.post(
      '/api/obsidian/preview',
      { bodyLimit: 8192 },
      async (req, res) => {
        const parsed = previewRequest.safeParse(req.body)
        if (!parsed.success) return res.code(422).send({})
        if (!configured) return res.code(404).send({})
        return files({ kind: 'preview', file: parsed.data.file }).catch(() =>
          res.code(404).send({}),
        )
      },
    )
    scoped.post(
      '/api/obsidian/append',
      { bodyLimit: 8192 },
      async (req, res) => {
        const parsed = appendRequest.safeParse(req.body)
        if (!parsed.success) return res.code(422).send({})
        if (!configured) return res.code(404).send({})
        const input = parsed.data
        const record = (await data.load(1, -1))?.data.insights?.find(
          (i) => i.id === input.id,
        )
        if (!matchesAppend(record, input)) return { status: 'changed' }
        const item = {
          ...record,
          picture: undefined,
          projectId: undefined,
          taskId: undefined,
          note: undefined,
        }
        return files({
          kind: 'append',
          file: input.file,
          version: input.version,
          item,
        }).catch(() => ({ status: 'unavailable' }))
      },
    )
    scoped.post(
      '/api/obsidian/check',
      { bodyLimit: 4096 },
      async (req, res): Promise<CheckReply | unknown> => {
        const parsed = checkRequest.safeParse(req.body)
        if (!parsed.success) return res.code(422).send({})
        if (!configured) return res.code(404).send({})
        const input = parsed.data
        const workspace = (await data.load(1, -1))?.data
        const task = workspace?.tasks.find((t) => t.id === input.taskId)
        const ref = task?.vaultCheck
        if (
          !task ||
          !ref ||
          ref.key !== input.key ||
          input.expected !== task.done ||
          input.synced !== ref.synced ||
          task.repeat ||
          workspace?.projects.some((p) => p.id === task.source && p.archived)
        )
          return { status: 'changed' }
        if (input.version && task.done === ref.synced)
          return { status: 'changed' }
        return files({
          kind: 'checkbox',
          file: ref.file,
          title: ref.title,
          done: task.done,
          version: input.version,
        }).catch((): CheckReply => ({ status: 'unavailable' }))
      },
    )
    scoped.post('/api/obsidian/note', { bodyLimit: 4096 }, async (req, res) => {
      const parsed = inspectRequest.safeParse(req.body)
      if (!parsed.success) return res.code(422).send({})
      if (!configured) return res.code(404).send({})
      const [receipt] = await run([parsed.data], parsed.data.action === 'write')
      return receipt.result
    })
  })

  // A file error must never undo a successful workspace transaction.
  return async (owner: number, targets?: Target[]) => {
    if (!configured || owner !== 1 || !targets?.length) return
    return run(targets.slice(0, 64), true).catch(() => [] as NoteReceipt[])
  }
}
