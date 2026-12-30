import {
  extendedWorkspace,
  legacyLoss,
  invalidDeliveryChange,
  workspaceLimit,
} from '../../src/domain/compatibility.ts'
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
const snapshotDay = new Intl.DateTimeFormat('sv-SE', {
  timeZone: process.env.TICKROOM_TIME_ZONE || 'Asia/Shanghai',
})
export async function migrate(db: Database) {
  for (const statement of [
    'CREATE TABLE IF NOT EXISTS accounts (id integer PRIMARY KEY, name text UNIQUE NOT NULL, salt text NOT NULL, password_hash text NOT NULL)',
    'ALTER TABLE accounts ADD COLUMN IF NOT EXISTS sync_id uuid NOT NULL DEFAULT gen_random_uuid()',
    'CREATE TABLE IF NOT EXISTS logins (digest text PRIMARY KEY, account integer NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, expires timestamptz NOT NULL)',
    'CREATE TABLE IF NOT EXISTS workspace_snapshots (owner integer NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, day date NOT NULL, revision integer NOT NULL, saved_at timestamptz NOT NULL DEFAULT now(), body jsonb NOT NULL, PRIMARY KEY(owner,day))',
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
export const maxBytes = workspaceLimit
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
    byName: (name: string) =>
      first<Account>(
        'SELECT id,name,salt,password_hash FROM accounts WHERE name=$1',
        name,
      ),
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
      first<Identity & { identity: string }>(
        'SELECT a.id,a.name,a.sync_id AS identity FROM logins l JOIN accounts a ON l.account=a.id WHERE digest=$1 AND expires>now()',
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
    async snapshots(owner: number) {
      return (
        await db.query(
          'SELECT day::text AS day,revision FROM workspace_snapshots WHERE owner=$1 ORDER BY day DESC LIMIT 14',
          [owner],
        )
      ).rows
    },
    async snapshot(owner: number, day: string) {
      return first<{ data: Workspace; savedAt: string }>(
        'SELECT body AS data,saved_at AS "savedAt" FROM workspace_snapshots WHERE owner=$1 AND day=$2::date',
        owner,
        day,
      )
    },
    async save(owner: number, payload: Commit, currentClient = true) {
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
      if (
        !currentClient &&
        (payload.restore
          ? extendedWorkspace(state.data)
          : legacyLoss(state.data, data))
      )
        return { status: 422, error: 'upgrade_required' }
      if (!payload.restore && invalidDeliveryChange(state.data, data))
        return { status: 422, error: 'check_delivery' }
      const body = JSON.stringify(data)
      if (Buffer.byteLength(body) > maxBytes) return { status: 413 }
      const result = await first<{ revision: number }>(
        // All CTEs see the pre-write row. Only the successful compare-and-swap
        // inserts the day's first recovery point, in the same transaction.
        `WITH updated AS (
          UPDATE workspaces SET revision=revision+1,body=$3::jsonb,operation=$4,
            before_restore=CASE WHEN $5 THEN body ELSE before_restore END,saved_at=now()
          WHERE owner=$1 AND revision=$2 RETURNING revision
        ), archived AS (
          INSERT INTO workspace_snapshots(owner,day,revision,body)
          SELECT owner,$6::date,revision,body FROM workspaces
          WHERE owner=$1 AND revision>0 AND EXISTS (SELECT 1 FROM updated)
            AND NOT EXISTS(SELECT 1 FROM workspace_snapshots WHERE owner=$1 AND day=$6::date)
          ON CONFLICT DO NOTHING
        ), pruned AS (
          DELETE FROM workspace_snapshots WHERE owner=$1 AND EXISTS (SELECT 1 FROM updated)
          AND day < $6::date - 13
        ) SELECT revision FROM updated`,
        owner,
        payload.revision,
        body,
        payload.operation,
        !!payload.restore,
        snapshotDay.format(new Date()),
      )
      if (result) {
        const notes: { id: string; request: string }[] = []
        if (
          owner === 1 &&
          payload.patch?.some((p) => p.type === 'row' && p.field === 'insights')
        ) {
          const before = new Map(
            state.data.insights?.map((i) => [i.id, i.obsidian?.request]),
          )
          for (const i of data.insights || []) {
            if (i.obsidian?.enabled && before.get(i.id) !== i.obsidian.request)
              notes.push({ id: i.id, request: i.obsidian.request })
          }
        }
        return { status: 200, revision: result.revision, notes }
      }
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
