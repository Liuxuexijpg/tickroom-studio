import type { FastifyInstance, FastifyRequest } from 'fastify'
import type { Database, Identity } from './data.ts'
import {
  emptyBook,
  feedbackChange,
  issueBook,
  recordChange,
  type IssueBook,
} from '../../src/domain/feedback.ts'
import pkg from '../package.json' with { type: 'json' }

export async function readBook(db: Database, owner: number) {
  const row = (
    await db.query('SELECT body FROM feedback_books WHERE owner=$1', [owner])
  ).rows[0] as { body: unknown } | undefined
  return row ? issueBook.parse(row.body) : emptyBook()
}
export async function saveBook(
  db: Database,
  owner: number,
  before: number,
  book: IssueBook,
) {
  const raw = JSON.stringify(issueBook.parse(book))
  if (Buffer.byteLength(raw) > 2 * 1024 * 1024 || book.revision <= before)
    throw Error('无效反馈记录')
  const saved =
    before === 0
      ? await db.query(
          'INSERT INTO feedback_books(owner,revision,body) VALUES ($1,$2,$3::jsonb) ON CONFLICT DO NOTHING RETURNING revision',
          [owner, book.revision, raw],
        )
      : await db.query(
          'UPDATE feedback_books SET revision=$2,body=$3::jsonb WHERE owner=$1 AND revision=$4 RETURNING revision',
          [owner, book.revision, raw, before],
        )
  return !!saved.rows.length
}
export function feedbackApi(
  app: FastifyInstance,
  db: Database,
  session: (req: FastifyRequest) => Promise<Identity | undefined>,
) {
  app.get('/api/feedback', async (req, res) => {
    const account = await session(req)
    if (!account) return res.code(401).send({})
    return readBook(db, account.id)
  })
  app.patch('/api/feedback', { bodyLimit: 65536 }, async (req, res) => {
    const account = await session(req)
    if (!account) return res.code(401).send({})
    const result = feedbackChange.safeParse(req.body)
    if (!result.success) return res.code(422).send({})
    const book = await readBook(db, account.id)
    if (book.revision !== result.data.revision) return res.code(409).send({})
    let next
    try {
      next = recordChange(book, result.data, pkg.version)
    } catch {
      return res.code(422).send({})
    }
    if (!(await saveBook(db, account.id, book.revision, next)))
      return res.code(409).send({})
    return next
  })
}
