import 'server-only'
import { sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import type { IngestBatch } from '@/domains/analytics/event'
import type { PerfBatch } from '@/domains/speed/report'
import { ANALYTICS_ADMIN_DATABASE_URL, ANALYTICS_DATABASE_URL } from '@/lib/env'
import * as schema from './analytics-schema'
import { attachPool, drainPool, keepAlive, POOL, poolReleased, STALE_AFTER_MS, STALE_BUSY_MS } from './index'
import { idleWatch, onePerConnection } from './one-per-connection'
import { parseDatabaseUrl } from './url'

// =============================================================================
// FILE: src/lib/db/analytics.ts — THE ANALYTICS DATABASE'S CONNECTION (A·2; plan docs/plans/2026-11-11-guardrails-infra-a2.md
// A2·1). Its own Postgres, as frata_app (no BYPASSRLS): the same two locks as the main database (ADR-0002), the row
// policies of drizzle-analytics/0002 and withAnalyticsTenant() here. Proved by scripts/verify/analytics-tenancy.sql.
//
// Never opened inside a main-database transaction, and never awaited by one: a stalled analytics database must not
// hold an order's connection (architecture review MAJOR 5). Small and quick to give up (speed review MED 7): 5
// connections (main 10 + analytics 5 per instance, against the pooler's 200), a 2 s connect timeout, and the role's
// own 2 s statement timeout in that database (drizzle-analytics/0000).
// =============================================================================

const ANALYTICS_POOL = { ...POOL, max: 5, connect_timeout: 2 } as const

let client: ReturnType<typeof drizzle<typeof schema>> | null = null
let raw: ReturnType<typeof postgres> | null = null
const idle = idleWatch(STALE_AFTER_MS, STALE_BUSY_MS)

function analyticsDb() {
  // A pool silent past its idle timeout slept with the instance (src/lib/db/index.ts STALE_AFTER_MS): drained, reopened.
  if (raw && idle.stale() !== null) {
    const old = raw
    client = null; raw = null
    drainPool(old)
  }
  if (!client) {
    attachPool()
    raw = onePerConnection(postgres(parseDatabaseUrl(ANALYTICS_DATABASE_URL, 'frata_app', 'ANALYTICS_DATABASE_URL'), ANALYTICS_POOL), ANALYTICS_POOL.max, idle, keepAlive)
    client = drizzle(raw, { schema, logger: { logQuery: () => { idle.touch(); poolReleased() } } })
  }
  return client
}

export type AnalyticsTx = Parameters<Parameters<ReturnType<typeof analyticsDb>['transaction']>[0]>[0]

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** One shop's rollups, read in one transaction with the shop set (as withTenant; the tenant comes from requireMember). */
export async function withAnalyticsTenant<T>(tenantId: string, work: (tx: AnalyticsTx) => Promise<T>): Promise<T> {
  if (typeof tenantId !== 'string' || !UUID.test(tenantId)) throw new Error('withAnalyticsTenant: not a shop id')
  try {
    return await analyticsDb().transaction(async (tx) => {
      await tx.execute(sql`select set_config('app.tenant_id', ${tenantId}, true)`)
      return work(tx)
    // One snapshot: a fold between statements can't make the funnel disagree with the totals (speed review L3).
    }, { isolationLevel: 'repeatable read', accessMode: 'read only' })
  } finally {
    poolReleased()
  }
}

/** Inserts waiting on the database at once, per instance, past which a beacon is dropped (speed review MED 7). */
const MAX_IN_FLIGHT = 20
let inFlight = 0

/**
 * One beacon in one round trip: ingest_events() sets the shop around its insert (then restores the caller's, and
 * refuses a different shop than one already set) and inserts under the events policy (it is not a definer). The
 * tenant is the host's (requireShop), never the body's. 'dropped' when the database is already behind; a failure
 * throws, and the caller (in after()) logs its name only.
 */
export async function ingestBatch(tenantId: string, visitorInput: string, batch: IngestBatch): Promise<number | 'dropped'> {
  if (typeof tenantId !== 'string' || !UUID.test(tenantId)) throw new Error('ingestBatch: not a shop id')
  if (inFlight >= MAX_IN_FLIGHT) return 'dropped'
  inFlight++
  try {
    const rows = await analyticsDb().execute<{ n: number }>(sql`select ingest_events(${tenantId}::uuid, ${visitorInput}, ${JSON.stringify(batch)}::jsonb) as n`)
    return Number((rows as unknown as { n: number }[])[0]?.n ?? 0)
  } finally {
    inFlight--
    poolReleased()
  }
}

/**
 * One signed-in speed report in one round trip (speed plan 0·2, 0·4): ingest_perf() sets the shop around its insert and
 * refuses another, under the perf_events policy. The tenant is the server's own check (requireMember's store, or
 * NO_SHOP for Admin and partners), never the body's. Shares the beacon's in-flight cap: 'dropped' when behind.
 */
export async function ingestPerf(tenantId: string, batch: PerfBatch): Promise<number | 'dropped'> {
  if (typeof tenantId !== 'string' || !UUID.test(tenantId)) throw new Error('ingestPerf: not a shop id')
  if (inFlight >= MAX_IN_FLIGHT) return 'dropped'
  inFlight++
  try {
    const rows = await analyticsDb().execute<{ n: number }>(sql`select ingest_perf(${tenantId}::uuid, ${JSON.stringify(batch)}::jsonb) as n`)
    return Number((rows as unknown as { n: number }[])[0]?.n ?? 0)
  } finally {
    inFlight--
    poolReleased()
  }
}

/**
 * Staff's ONE read of the visits database (speed plan 0·5; tenancy review H3): admin_perf() as frata_admin, who may run
 * nothing else there (analytics-tenancy.sql § 4). Called only from src/lib/admin/speed.ts (check:tenant). One
 * connection per call, ended at once (Admin's own rule, src/lib/db/admin.ts). The answer is unchecked JSON: the caller parses it.
 */
export async function adminPerf(from: string, to: string, hourly: boolean): Promise<unknown> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) throw new Error('adminPerf: not a day')
  const db = postgres(parseDatabaseUrl(ANALYTICS_ADMIN_DATABASE_URL, 'frata_admin', 'ANALYTICS_ADMIN_DATABASE_URL'), { ...POOL, max: 1, idle_timeout: 2, connect_timeout: 3 })
  try {
    const [row] = await db<{ p: unknown }[]>`select admin_perf(${from}::date, ${to}::date, ${hourly}) as p`
    return row?.p ?? null
  } finally {
    await db.end({ timeout: 2 })
  }
}
