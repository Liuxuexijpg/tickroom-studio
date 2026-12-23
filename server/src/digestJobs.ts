import {
  digestReport,
  formatMoment,
  planInput,
  sourceIssue,
  maxPlans,
  defaultDigest,
  type DigestSelection,
  type SelectionPreview,
  type DigestPlan,
  type DigestReport,
  type DigestRun,
  type FeedStatus,
  type PlanView,
  type RunDetail,
} from '../../src/domain/learningDigest.ts'
import { dayBefore, digestFeeds } from './digestFeeds.ts'
import { generateEdition, excerpts, type DigestAI } from './digestSummary.ts'
import type { Database } from './data.ts'
import type { FileCall } from './vaultFiles.ts'

export type DigestOptions = {
  zone?: string
  now?: () => number
  send?: typeof fetch
  scheduled?: boolean
}
type PlanRow = {
  id: string
  revision: string
  config: DigestPlan
  first_day: string
}
type QueueRow = {
  id: string
  owner: number
  plan_id: string
  day: string
  config: DigestPlan
  ticket: string
}
type ReportRow = { id: string; report: DigestReport }
type RunRow = Omit<DigestRun, 'started' | 'finished' | 'planId'> & {
  plan_id: string
  started: Date | string
  finished?: Date | string
  report?: DigestReport
}
const summaryFields =
  "id, plan_id, day, config->>'name' AS name, manual, state, coalesce(jsonb_array_length(report->'articles'),0) AS count, checks, report->>'mode' AS mode, error, archive, file, started, finished"
function summary(r: RunRow): RunDetail {
  return {
    id: r.id,
    planId: r.plan_id,
    name: r.name,
    day: r.day,
    state: r.state,
    count: r.count,
    checks: r.checks,
    mode: r.mode ?? undefined,
    error: r.error ?? undefined,
    file: r.file ?? undefined,
    archive: r.archive,
    manual: r.manual,
    started: new Date(r.started).toISOString(),
    finished: r.finished ? new Date(r.finished).toISOString() : undefined,
    ...(r.report ? { report: digestReport.parse(r.report) } : {}),
  }
}
export function clockAt(ms: number, zone: string) {
  const stamp = formatMoment(new Date(ms).toISOString(), zone)
  return { day: stamp.slice(0, 10), time: stamp.slice(11, 16) }
}
const weekday = (day: string) => new Date(day + 'T12:00:00Z').getUTCDay() || 7
export function nextDigest(
  plan: PlanRow,
  now: ReturnType<typeof clockAt>,
  done: boolean,
) {
  if (!plan.config.enabled) return
  for (let offset = 0; offset <= 7; offset++) {
    if (offset === 0 && done) continue
    const day = dayBefore(now.day, -offset)
    if (day >= plan.first_day && plan.config.days.includes(weekday(day)))
      return day + ' ' + plan.config.time
  }
}
export async function migrateDigests(db: Database) {
  for (const statement of [
    'CREATE TABLE IF NOT EXISTS learning_plans(owner integer NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,id uuid PRIMARY KEY DEFAULT gen_random_uuid(),revision uuid NOT NULL DEFAULT gen_random_uuid(),config jsonb NOT NULL,first_day text NOT NULL,slot smallint NOT NULL CHECK(slot BETWEEN 1 AND 8), UNIQUE(owner,slot))',
    "CREATE UNIQUE INDEX IF NOT EXISTS learning_plan_names ON learning_plans(owner,lower(config->>'name'))",
    "CREATE TABLE IF NOT EXISTS learning_runs(owner integer NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,id uuid PRIMARY KEY DEFAULT gen_random_uuid(),plan_id uuid NOT NULL,day text NOT NULL,config jsonb NOT NULL,manual boolean NOT NULL,state text NOT NULL DEFAULT 'queued',ticket uuid,started timestamptz NOT NULL DEFAULT now(),finished timestamptz,checks jsonb NOT NULL DEFAULT '[]',report jsonb,error text,archive text NOT NULL DEFAULT 'off',file text,attempts integer NOT NULL DEFAULT 0,try_after timestamptz, UNIQUE(owner,plan_id,day))",
    'CREATE INDEX IF NOT EXISTS learning_history ON learning_runs(owner,day DESC,started DESC)',
    "CREATE INDEX IF NOT EXISTS learning_queue ON learning_runs(state,started) WHERE state IN ('queued','collecting','writing')",
  ])
    await db.query(statement)
}

// Only the owner can schedule work using the server's dedicated vault.
const owner = 1
export class DigestJobs {
  private db: Database
  private files: FileCall
  private ai: DigestAI
  private clock: () => number
  private collect: ReturnType<typeof digestFeeds>
  readonly zone: string
  private busy?: Promise<void>
  private requested = false
  private stopping = new AbortController()
  constructor(
    db: Database,
    files: FileCall,
    ai: DigestAI,
    options: DigestOptions = {},
  ) {
    this.db = db
    this.files = files
    this.ai = ai
    this.zone = options.zone || 'Asia/Shanghai'
    this.clock = options.now ?? Date.now
    this.collect = digestFeeds(this.zone, options.send, this.clock)
  }
  private async rows<T>(sql: string, ...params: unknown[]) {
    return (await this.db.query(sql, params)).rows as T[]
  }
  private now() {
    return clockAt(this.clock(), this.zone)
  }
  private stamp() {
    return new Date(this.clock()).toISOString()
  }
  private plans() {
    return this.rows<PlanRow>(
      'SELECT id,revision,config,first_day FROM learning_plans WHERE owner=$1 ORDER BY slot',
      owner,
    )
  }
  private async today(day: string) {
    return new Set(
      (
        await this.rows<{ plan_id: string }>(
          'SELECT plan_id FROM learning_runs WHERE owner=$1 AND day=$2',
          owner,
          day,
        )
      ).map((r) => r.plan_id),
    )
  }
  async latest() {
    const now = this.now()
    const [last] = await this.rows<{
      name: string
      day: string
      count: number
    }>(
      "SELECT config->>'name' AS name,day,jsonb_array_length(report->'articles') AS count FROM learning_runs WHERE owner=$1 AND state='complete' ORDER BY day DESC,started DESC LIMIT 1",
      owner,
    )
    return { today: now.day, latest: last }
  }
  async list(limit = 30) {
    const now = this.now()
    const [saved, done, history, model, files] = await Promise.all([
      this.plans(),
      this.today(now.day),
      this.rows<RunRow>(
        'SELECT ' +
          summaryFields +
          ' FROM learning_runs WHERE owner=$1 ORDER BY day DESC,started DESC,id LIMIT $2',
        owner,
        limit + 1,
      ),
      this.ai.model(owner),
      this.files({ kind: 'info' }).catch(() => undefined),
    ])
    const plans: PlanView[] = saved.map((p) => ({
      id: p.id,
      revision: p.revision,
      config: p.config,
      next: nextDigest(p, now, done.has(p.id)),
    }))
    return {
      today: now.day,
      zone: this.zone,
      plans,
      runs: history.slice(0, limit).map(summary),
      more: history.length > limit,
      model,
      canArchive: !!files?.canDigest,
    }
  }
  async detail(id: string) {
    const [r] = await this.rows<RunRow>(
      'SELECT ' +
        summaryFields +
        ',report FROM learning_runs WHERE id=$1 AND owner=$2',
      id,
      owner,
    )
    return r ? summary(r) : undefined
  }
  async save(input: DigestPlan, id?: string, revision?: string) {
    const config = planInput.parse(input)
    const now = this.now()
    // Enabling a plan after today's slot must not trigger an unexpected bill.
    const first = now.time >= config.time ? dayBefore(now.day, -1) : now.day
    const data = JSON.stringify(config)
    const fields = ' RETURNING id,revision'
    const [plan] = id
      ? await this.rows<{ id: string; revision: string }>(
          'UPDATE learning_plans SET config=$1::jsonb, first_day=$2, revision=gen_random_uuid() WHERE owner=$3 AND id=$4 AND revision=$5' +
            fields,
          data,
          first,
          owner,
          id,
          revision,
        )
      : await this.rows<{ id: string; revision: string }>(
          'INSERT INTO learning_plans(owner,config,first_day,slot) SELECT $1,$2::jsonb,$3,s FROM generate_series(1,$4::int) AS s WHERE NOT EXISTS (SELECT 1 FROM learning_plans WHERE owner=$1 AND slot=s) ORDER BY s LIMIT 1' +
            fields,
          owner,
          data,
          first,
          maxPlans,
        )
    return plan
  }
  async remove(id: string, revision: string) {
    const [deleted] = await this.rows<{ id: string }>(
      'DELETE FROM learning_plans WHERE owner=$1 AND id=$2 AND revision=$3 RETURNING id',
      owner,
      id,
      revision,
    )
    return !!deleted
  }
  // A unique constraint on (owner,plan_id,day) arbitrates concurrent workers,
  // double clicks, and a manual run racing the scheduled time.
  async enqueue(id: string, revision: string, manual: boolean, retry?: string) {
    const day = this.now().day
    if (retry && !manual) return
    const [r] = retry
      ? await this.rows<{ id: string }>(
          "UPDATE learning_runs r SET config=p.config, state='queued',started=$6::timestamptz,manual=true,ticket=NULL,finished=NULL,error=NULL,checks='[]' FROM learning_plans p WHERE r.owner=$1 AND p.owner=$1 AND p.id=$2 AND p.id=r.plan_id AND p.revision=$3 AND r.day=$4 AND r.id=$5 AND r.state IN ('failed','empty') AND r.report IS NULL RETURNING r.id",
          owner,
          id,
          revision,
          day,
          retry,
          this.stamp(),
        )
      : await this.rows<{ id: string }>(
          'INSERT INTO learning_runs(owner,plan_id,day,config,manual,started) SELECT owner,id,$4,config,$5,$6::timestamptz FROM learning_plans WHERE owner=$1 AND id=$2 AND revision=$3 ON CONFLICT(owner,plan_id,day) DO NOTHING RETURNING id',
          owner,
          id,
          revision,
          day,
          manual,
          this.stamp(),
        )
    return r?.id
  }
  private async schedule() {
    const now = this.now()
    const plans = await this.plans()
    if (!plans.some((p) => p.config.enabled)) return
    const done = await this.today(now.day)
    for (const p of plans) {
      const target = nextDigest(p, now, done.has(p.id))
      if (target && target <= now.day + ' ' + now.time)
        await this.enqueue(p.id, p.revision, false)
    }
  }
  private async claim() {
    const now = this.stamp()
    await this.db.query(
      "UPDATE learning_runs SET state='failed',error='interrupted',finished=$2::timestamptz WHERE owner=$1 AND state IN ('writing','collecting') AND started<($2::timestamptz-interval '8 minutes')",
      [owner, now],
    )
    return (
      await this.rows<QueueRow>(
        "UPDATE learning_runs SET state='collecting',started=$2::timestamptz,ticket=gen_random_uuid() WHERE id=(SELECT id FROM learning_runs WHERE owner=$1 AND state='queued' ORDER BY started,id LIMIT 1 FOR UPDATE SKIP LOCKED) AND state='queued' RETURNING id,owner,plan_id,config,day,ticket",
        owner,
        now,
      )
    )[0]
  }
  private async finish(
    job: QueueRow,
    state: 'failed' | 'empty',
    error?: string,
    checks: FeedStatus[] = [],
  ) {
    await this.db.query(
      "UPDATE learning_runs SET state=$3,finished=$4::timestamptz,checks=$5::jsonb,error=$6 WHERE id=$1 AND ticket=$2 AND state IN ('collecting','writing')",
      [
        job.id,
        job.ticket,
        state,
        this.stamp(),
        JSON.stringify(checks),
        error || null,
      ],
    )
  }
  private async recentLinks(id: string, day: string) {
    const recent = await this.rows<{ url: string }>(
      "SELECT elem->>'url' AS url FROM learning_runs CROSS JOIN LATERAL jsonb_array_elements(report->'articles') AS elem WHERE owner=$1 AND plan_id=$2 AND state='complete' AND day>=$3 AND day<$4",
      owner,
      id,
      dayBefore(day, 7),
      day,
    )
    return new Set(recent.map((r) => r.url))
  }
  async preview({
    id,
    ...selection
  }: DigestSelection): Promise<SelectionPreview> {
    const day = this.now().day
    const skip = id ? await this.recentLinks(id, day) : new Set<string>()
    const { checks, items } = await this.collect(
      { ...defaultDigest(), ...selection },
      day,
      skip,
      this.stopping.signal,
    )
    return {
      day,
      checks,
      items: items.map(({ source, title, published, url, signal }) => ({
        source,
        title,
        published,
        url,
        signal,
      })),
    }
  }
  private async generate(job: QueueRow) {
    const signal = this.stopping.signal
    const { day, id, ticket } = job
    if (day !== this.now().day) return this.finish(job, 'failed', 'expired')
    const config = planInput.parse(job.config)
    const result = await this.collect(
      config,
      day,
      await this.recentLinks(job.plan_id, day),
      signal,
    )
    const { items, checks } = result
    if (signal.aborted) return this.finish(job, 'failed', 'interrupted')
    if (!items.length) {
      return checks.some(sourceIssue)
        ? this.finish(job, 'failed', 'feeds', checks)
        : this.finish(job, 'empty', undefined, checks)
    }
    if (config.summarize) {
      const changed = await this.rows(
        "UPDATE learning_runs SET state='writing',checks=$3::jsonb WHERE id=$1 AND ticket=$2 AND state='collecting' RETURNING id",
        id,
        ticket,
        JSON.stringify(checks),
      )
      if (!changed.length) return
    }
    const { edition, error } = config.summarize
      ? await generateEdition(items, this.ai, owner, signal)
      : { edition: excerpts(items), error: undefined }
    if (signal.aborted) return this.finish(job, 'failed', 'interrupted', checks)
    const report = digestReport.parse({
      id,
      day,
      zone: this.zone,
      name: config.name,
      generated: this.stamp(),
      checks,
      ...edition,
    })
    // Commit the result once. A vault failure, or restart after this point,
    // only retries the file export, never the provider request.
    await this.db.query(
      "UPDATE learning_runs SET state='complete',finished=$3::timestamptz,checks=$4::jsonb,report=$5::jsonb,error=$6,archive=$7,try_after=$3::timestamptz WHERE id=$1 AND ticket=$2 AND state IN ('collecting','writing')",
      [
        id,
        ticket,
        report.generated,
        JSON.stringify(checks),
        JSON.stringify(report),
        error ?? null,
        config.archive ? 'pending' : 'off',
      ],
    )
  }
  async exportAgain(id: string) {
    const [r] = await this.rows(
      "UPDATE learning_runs SET archive='pending',attempts=0,try_after=$3::timestamptz WHERE owner=$1 AND id=$2 AND state='complete' AND archive IN ('off','unavailable','conflict') RETURNING id",
      owner,
      id,
      this.stamp(),
    )
    return !!r
  }
  private async archive() {
    const now = this.stamp()
    const pending = await this.rows<ReportRow & { attempts: number }>(
      "UPDATE learning_runs SET attempts=attempts+1,try_after=$2::timestamptz+interval '5 minutes' WHERE id IN (SELECT id FROM learning_runs WHERE owner=$1 AND state='complete' AND archive IN ('pending','unavailable') AND try_after<=$2::timestamptz ORDER BY try_after LIMIT 5 FOR UPDATE SKIP LOCKED) RETURNING id,report,attempts",
      owner,
      now,
    )
    for (const row of pending) {
      const receipt = await this.files({
        kind: 'digest',
        report: row.report,
      }).catch(() => ({ status: 'unavailable' }) as const)
      const retry =
        receipt.status === 'unavailable' && row.attempts < 4
          ? new Date(
              this.clock() + [10, 60, 360][row.attempts - 1] * 60000,
            ).toISOString()
          : null
      await this.db.query(
        'UPDATE learning_runs SET archive=$3,file=$4,try_after=$5::timestamptz WHERE id=$1 AND attempts=$2',
        [
          row.id,
          row.attempts,
          receipt.status,
          receipt.status === 'written' ? receipt.file : null,
          retry,
        ],
      )
    }
  }
  // Single, bounded worker per server. The queue persists through restarts.
  tick() {
    if (this.stopping.signal.aborted) return Promise.resolve()
    this.requested = true
    if (this.busy) return this.busy
    this.busy = (async () => {
      do {
        this.requested = false
        await this.schedule()
        await this.archive()
        for (let i = 0; i < maxPlans && !this.stopping.signal.aborted; i++) {
          const job = await this.claim()
          if (!job) break
          try {
            await this.generate(job)
          } catch {
            await this.finish(job, 'failed', 'failed')
          }
          if (!this.stopping.signal.aborted) await this.archive()
        }
      } while (this.requested && !this.stopping.signal.aborted)
    })().finally(() => {
      this.busy = undefined
    })
    return this.busy
  }
  async stop() {
    this.stopping.abort()
    await this.busy?.catch(() => {})
  }
}
