import 'server-only'
import { sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import { POOL, type Tx } from './index'
import { onePerConnection } from './one-per-connection'
import { DATABASE_URL_STUDIO_CRON } from '@/lib/env'
import * as schema from './schema'
import { parseDatabaseUrl } from './url'

// =============================================================================
// FILE: src/lib/db/studio-cron.ts — STUDIO'S RUNNER LOGIN (V3b K6 row 2; tenancy M1 of V3a). The cron's ids-only lists
// (app_studio_due, a session's facts, its clean-up and deletion ids, the marks, the bind sweep) run only as
// frata_studio_cron (drizzle/0186), never as the app's login, so no person's request can reach them. The role holds no
// table and only those definers (and the cron's unbound end and settle). Imported by src/lib/db/studio.ts and
// src/lib/studio/cron.ts only (check:studio). Unset: the runner refuses (never falls back to the app's login).
// =============================================================================

export class StudioCronDbMissing extends Error { override name = 'StudioCronDbMissing' }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX = 2
let client: ReturnType<typeof drizzle<typeof schema>> | null = null

/** The runner's connection (two at most: the cron runs once a minute, its steps a few at a time). */
export function cronDb() {
  if (!DATABASE_URL_STUDIO_CRON) throw new StudioCronDbMissing('DATABASE_URL_STUDIO_CRON is not set')
  client ??= drizzle(onePerConnection(postgres(parseDatabaseUrl(DATABASE_URL_STUDIO_CRON, 'frata_studio_cron', 'DATABASE_URL_STUDIO_CRON'), { ...POOL, max: MAX, idle_timeout: 5 }), MAX), { schema })
  return client
}

/** One store's transaction as the runner (the store's id from app_studio_due's list, never from a request). */
export function withCronTenant<T>(tenantId: string, work: (tx: Tx) => Promise<T>): Promise<T> {
  if (typeof tenantId !== 'string' || !UUID.test(tenantId)) throw new Error('withCronTenant: not a shop id')
  return cronDb().transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.tenant_id', ${tenantId}, true)`)
    return work(tx as unknown as Tx)
  })
}
