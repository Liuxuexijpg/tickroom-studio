import type { Workspace } from '../../src/domain/model.ts'
import { blankWorkspace } from '../../src/domain/seed.ts'
import {
  applyChanges,
  commitSchema,
  type Snapshot,
} from '../../src/domain/cloud.ts'
import type { z } from 'zod'

export interface Database {
  query(sql: string, params?: unknown[]): Promise<{ rows: unknown[] }>
}
export async function migrate(db: Database) {
  for (const statement of [
    'CREATE TABLE IF NOT EXISTS accounts (id integer PRIMARY KEY, name text UNIQUE NOT NULL, salt text NOT NULL, password_hash text NOT NULL)',
    'CREATE TABLE IF NOT EXISTS logins (digest text PRIMARY KEY, account integer NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, expires timestamptz NOT NULL)',
    'CREATE TABLE IF NOT EXISTS feedback_books (owner integer PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE, revision integer NOT NULL CHECK(revision>0), body jsonb NOT NULL)',
    'CREATE INDEX IF NOT EXISTS expiry ON logins (expires)',
    'CREATE TABLE IF NOT EXISTS workspaces (owner integer PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE, revision integer NOT NULL DEFAULT 0, body jsonb NOT NULL, before_restore jsonb, operation uuid, saved_at timestamptz NOT NULL DEFAULT now())',
  ])
    await db.query(statement)
}
export type Account = {
  id: number
  name: string
  salt: string
  password_hash: string
}
export type Identity = Pick<Account, 'name' | 'id'>
type Current = Snapshot & { operation: string | null }
type Commit = z.infer<typeof commitSchema>
export const maxBytes = 8 * 1024 * 1024
export function repository(db: Database) {
  async function first<T>(
    sql: string,
    ...params: unknown[]
  ): Promise<T | undefined> {
    return (await db.query(sql, params)).rows[0] as T | undefined
  }
  const current = (owner: number) =>
    first<Current>(
      'SELECT revision,body AS data,operation FROM workspaces WHERE owner=$1',
      owner,
    )
  return {
    owner: () =>
      first<Account>(
        'SELECT id,name,salt,password_hash FROM accounts WHERE id=1',
      ),
    activate: (name: string, salt: string, hash: string) =>
      first<Identity>(
        'WITH created AS (INSERT INTO accounts(id,name,salt,password_hash) VALUES(1,$1,$2,$3) ON CONFLICT DO NOTHING RETURNING id,name), initialized AS (INSERT INTO workspaces(owner,body) SELECT id,$4::jsonb FROM created) SELECT * FROM created',
        name,
        salt,
        hash,
        JSON.stringify(blankWorkspace()),
      ),
    async login(digest: string, account: Account) {
      await db.query('DELETE FROM logins WHERE expires <= now()')
      return first<Identity>(
        "INSERT INTO logins(digest,account,expires) SELECT $1,id,now()+interval '14 days' FROM accounts WHERE id=$2 AND password_hash=$3 RETURNING account AS id",
        digest,
        account.id,
        account.password_hash,
      )
    },
    session: (digest: string) =>
      first<Identity>(
        'SELECT a.id,a.name FROM logins l JOIN accounts a ON l.account=a.id WHERE digest=$1 AND expires>now()',
        digest,
      ),
    logout: (digest: string) =>
      db.query('DELETE FROM logins WHERE digest=$1', [digest]),
    revokeOthers: (id: number, digest: string) =>
      db.query('DELETE FROM logins WHERE account=$1 AND digest<>$2', [
        id,
        digest,
      ]),
    async load(id: number, revision: number) {
      return first<Snapshot>(
        'SELECT revision,body AS data FROM workspaces WHERE owner=$1 AND revision<>$2',
        id,
        revision,
      )
    },
    async save(owner: number, payload: Commit) {
      const state = await current(owner)
      if (!state) throw Error('Missing workspace')
      if (state.operation === payload.operation)
        return { status: 200, revision: state.revision }
      if (payload.revision !== state.revision) return { status: 409 }
      let data: Workspace
      try {
        data = payload.restore ?? applyChanges(state.data, payload.patch!)
      } catch {
        return { status: 422 }
      }
      const body = JSON.stringify(data)
      if (Buffer.byteLength(body) > maxBytes) return { status: 413 }
      const result = await first<{ revision: number }>(
        'UPDATE workspaces SET revision=revision+1,body=$3::jsonb,operation=$4,before_restore=CASE WHEN $5 THEN body ELSE before_restore END,saved_at=now() WHERE owner=$1 AND revision=$2 RETURNING revision',
        owner,
        payload.revision,
        body,
        payload.operation,
        !!payload.restore,
      )
      if (result) return { status: 200, revision: result.revision }
      const latest = await current(owner)
      return latest?.operation === payload.operation
        ? { status: 200, revision: latest.revision }
        : { status: 409 }
    },
    recovery: (owner: number) =>
      first<{ data: Workspace }>(
        'SELECT before_restore AS data FROM workspaces WHERE owner=$1 AND before_restore IS NOT NULL',
        owner,
      ),
  }
}
