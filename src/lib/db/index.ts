import 'server-only'
import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import { attachDatabasePool, waitUntil } from '@vercel/functions'
import { DATABASE_URL } from '@/lib/env'
import * as schema from './schema'
import { parseDatabaseUrl } from './url'
import { capped, idleWatch, onePerConnection, slotWatch, type SlotWatch } from './one-per-connection'
import { withArrayTypes } from './pg-arrays'

// =============================================================================
// FILE: src/lib/db/index.ts
//
// THE ONE CONNECTION. It logs in as `frata_app` (drizzle/0001), a role with no
// BYPASSRLS, so every tenant table's policy applies to it. Never connect the app
// as `postgres`: that role bypasses the policies that keep merchants apart.
//
// prepare:false because Supabase's pooler runs in transaction mode.
// Lazy, so a build with no DATABASE_URL still compiles every page.
//
// ⚠️ THE URL IS CHECKED BEFORE postgres.js SEES IT. postgres.js throws
// `Invalid URL` with the whole string — password included — as the error's
// `input`, and Vercel logs it (2026-11-06: a password containing `/` leaked
// this way). parseDatabaseUrl (./url.ts) fails with a message, never the value.
// =============================================================================

/**
 * The pool (speed review P12): an idle connection is let go after 20 s, so warm-but-idle functions stop holding
 * Supavisor's client slots (about 200 on small tiers: 20 instances × 10 used them all); a connect that hangs
 * fails in 5 s; a connection is renewed every 10 minutes. `prepare: false` for Supavisor's transaction mode.
 * Every pool is wrapped in `onePerConnection` (./one-per-connection.ts): no query is sent behind another on a connection.
 */
export const POOL = { prepare: false, max: 10, idle_timeout: 20, connect_timeout: 5, max_lifetime: 600 } as const

let client: ReturnType<typeof drizzle<typeof schema>> | null = null

/**
 * Vercel Fluid keeps an instance alive between requests; attachDatabasePool (owner, 2026-11-08) holds the function
 * open (waitUntil) until the pool's idle timeout after its last use, so idle connections close cleanly instead of
 * being frozen with the instance. It knows pg, not postgres-js, so it is handed a pg-shaped adapter whose `release`
 * fires after each tenant transaction (withTenant). Only on Vercel: elsewhere there is no request context to extend.
 */
const released: (() => void)[] = []
export const poolReleased = () => { for (const f of released) f() }

/**
 * Attached once, whichever pool opens first. Every query (both pools, through drizzle's logger) also counts as a
 * release, so a request whose last query ran outside withTenant (accessFor, every Admin read) still holds the
 * function open until its connections idle out. Without it a frozen instance kept Admin's sockets, and the next
 * request waited on a dead one: Admin pages that hung (owner, 2026-11-09).
 */
let attached = false
export function attachPool() {
  if (attached || !process.env.VERCEL) return
  attached = true
  attachDatabasePool({ options: { idleTimeoutMillis: POOL.idle_timeout * 1000 }, on: (_event: 'release', listener: () => void) => { released.push(listener) } })
}

/** On Vercel, each query's and transaction's whole life (its wait for a slot included) holds the function up
 *  (./one-per-connection.ts keepAlive), for at most HOLD_CAP_MS: past the roles' 20 s statement timeout a query that
 *  has not settled is lost on a dead socket, and must not keep an instance billed to maxDuration. Elsewhere there is no
 *  request to hold. The short-lived pools (Admin's per request, builder's, studio cron's, idle_timeout 5 s) take none. */
export const HOLD_CAP_MS = 25_000
export const keepAlive = (p: Promise<unknown>) => { if (process.env.VERCEL) waitUntil(capped(p, HOLD_CAP_MS)) }

let raw: ReturnType<typeof postgres> | null = null

/**
 * The app's pool asks the server nothing on connect (speed plan 1·9): postgres.js's `fetch_types` costs one round trip
 * on every new connection, before its first query; the built-in array types are registered instead (./pg-arrays.ts,
 * proved by pg-arrays.int.test.ts over every array column).
 */
export const APP_POOL = { ...POOL, fetch_types: false } as const

/**
 * A POOL SILENT LONGER THAN THIS SLEPT WITH ITS INSTANCE (2026-12-01, ./one-per-connection.ts idleWatch): every healthy
 * connection closes after POOL.idle_timeout, so past it plus a margin none should be open, and any still held is a
 * socket frozen with the instance. db() then drains the old pool and opens a fresh one: free when the pool was healthy
 * (nothing open to reuse), and it spares the first request after a quiet spell the dead connections. While a slot is
 * held the bar is STALE_BUSY_MS, past anything the database lets a statement or a transaction sit. At most one drop per
 * silence, so pools cannot pile up. Proof: __tests__/idle-pool.int.test.ts (a proxy freezes the sockets), idle-watch.test.ts.
 */
export const STALE_AFTER_MS = (POOL.idle_timeout + 5) * 1000
export const STALE_BUSY_MS = 90_000
const appIdle = idleWatch(STALE_AFTER_MS, STALE_BUSY_MS)

export function db() {
  const gap = raw ? appIdle.stale() : null
  if (gap !== null) {
    dropPool()
    console.info(`[db] pool silent ${Math.round(gap / 1000)} s: opened a fresh one`)
  }
  if (!client) {
    attachPool()
    raw = onePerConnection(withArrayTypes(postgres(parseDatabaseUrl(DATABASE_URL, 'frata_app'), APP_POOL)), POOL.max, appIdle, keepAlive)
    client = drizzle(raw, { schema, logger: { logQuery: () => { appIdle.touch(); poolReleased() } } })
  }
  return client
}

/** The old pool drains (its queries have RECYCLE.drainSeconds to finish, never killed); the next db() opens a fresh one. */
function dropPool() {
  const old = raw
  client = null; raw = null
  if (old) drainPool(old)
}
/** Ends a pool kindly: its queries have RECYCLE.drainSeconds to finish before it is closed. */
export const drainPool = (old: { end: (o: { timeout: number }) => Promise<unknown> }) => void old.end({ timeout: RECYCLE.drainSeconds }).catch(() => undefined)

/**
 * Drops this instance's pool: the next db() opens a fresh one. For a query that never answered — a pooled connection lost
 * to a paused instance or to its own idle close racing a new query (Supabase KB: "hanging queries in Serverless
 * Functions"; 2026-11-11: Admin requests waited to Vercel's 60 s).
 *
 * ⚠️ THE OLD POOL DRAINS, IT IS NEVER KILLED (speed plan X1, 2026-11-29). It used to end in 1 s, which destroyed every
 * healthy transaction still running on it: 10 transactions holding the slots for 6 s all failed CONNECTION_DESTROYED at
 * 4.2 s on the 10× seed, an order being placed among them. Now its queries have 30 s to finish, and an instance recycles
 * at most once every 30 s, so draining pools never pile up past Supavisor's client slots.
 */
export const RECYCLE = { drainSeconds: 30, cooldownMs: 30_000 } as const
let recycledAt = -Infinity
export function recyclePool(now = Date.now()): boolean {
  if (now - recycledAt < RECYCLE.cooldownMs) return false
  recycledAt = now
  dropPool()
  return true
}

/** How long `withFreshPool` waits for a slot when every one is busy before it calls the pool lost. */
export const BUSY_CAP_MS = 15_000

/**
 * `work` with a deadline; past it, the pool is recycled and `work` runs once more on fresh connections. For the first,
 * cheap query of a request (who is signing in), so a lost connection costs seconds, not the request.
 *
 * The deadline starts when `work`'s query is granted a slot (`slotWatch`, ./one-per-connection.ts), not when it is asked
 * for (speed plan X1): a query queued behind busy, healthy transactions is waiting its turn, not lost. A query still
 * queued after BUSY_CAP_MS is treated as lost (every slot hung). A `work` that never meets a slot is timed from the start.
 */
export async function withFreshPool<T>(work: () => Promise<T>, ms = 3000): Promise<T> {
  const w: SlotWatch = { queued: false, grantedAt: null }
  const t0 = Date.now()
  // `await` inside the run: postgres.js and drizzle start a query when it is awaited, so it must be awaited in here.
  const first = slotWatch.run(w, async () => await work())
  const verdict = await new Promise<'ok' | 'late'>((resolve) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const arm = (from: number, wait: number) => { clearTimeout(timer); timer = setTimeout(check, Math.max(0, from + wait - Date.now())) }
    function check() {
      const now = Date.now()
      if (w.grantedAt !== null) return now - w.grantedAt >= ms ? resolve('late') : arm(w.grantedAt, ms)
      if (w.queued) {
        if (now - t0 >= BUSY_CAP_MS) return resolve('late')
        w.onGrant = () => arm(w.grantedAt!, ms)
        return arm(t0, BUSY_CAP_MS)
      }
      resolve('late')
    }
    arm(t0, ms)
    first.then(() => { clearTimeout(timer); resolve('ok') }, () => { clearTimeout(timer); resolve('ok') })
  })
  if (verdict === 'ok') return first
  console.error('[db] a pooled connection did not answer; opening a fresh pool')
  recyclePool()
  return work()
}

export type Db = ReturnType<typeof db>
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
