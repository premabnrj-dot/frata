import { AsyncLocalStorage } from 'node:async_hooks'
import type postgres from 'postgres'

/** What a caller inside `slotWatch.run` learns about its own queries (speed plan X1, 2026-11-29): whether one had to
 *  wait for a free slot, and when the first was granted one. `withFreshPool` (./index.ts) starts its deadline at the
 *  grant: a busy pool is not a lost connection. */
export type SlotWatch = { queued: boolean; grantedAt: number | null; onGrant?: () => void }
export const slotWatch = new AsyncLocalStorage<SlotWatch>()

// =============================================================================
// FILE: src/lib/db/one-per-connection.ts — OUTSIDE A TRANSACTION, NO QUERY SENT BEHIND ANOTHER ON A CONNECTION (2026-11-23).
//
// Admin › Partners hung to Vercel's 60 s limit. Supavisor's log for those requests shows their connections
// authenticated, then idle until the client closed them, while the page's queries waited: answers lost, not a slow
// statement (frata_admin's statement_timeout is 20 s). postgres.js pipelines a parameterless query onto a connection
// that is already running one once every connection in the pool is busy, and through Supavisor's transaction mode a
// pipelined answer can be lost. Admin › Partners sends the most reads at once (three counts, two lists, Today's sources,
// the layout's own) on Admin's two connections.
//
// The fix holds the pool's queries to its size: a query waits for a free slot instead of riding behind another. A query
// (`unsafe`, every drizzle query outside a transaction) holds a slot while it runs; a transaction (`begin`) holds one for
// its whole length. Inside a transaction postgres.js may still send parameterless statements behind one another on the
// transaction's own connection (speed review LOW-1); Supavisor keeps one server connection for a transaction's length. A
// transaction that waits on a pool read outside itself could wait for ever with every slot held by transactions, as it
// already could for a connection; nothing here does that (withTenant's work runs on its own tx). (postgres.js's own `max_pipeline: 0`
// would do it, but it also stops `begin` from claiming its connection: UNSAFE_TRANSACTION.)
// Proof: src/lib/db/__tests__/pipeline.int.test.ts counts queries in flight on the wire.
// =============================================================================

type Sql = ReturnType<typeof postgres>

/**
 * WHEN A POOL WAS LAST USED (2026-12-01). A pool kept across requests (the app's, the visits database's) must not be
 * trusted after its instance slept: Vercel pauses an idle instance with its sockets open, and on waking a query lands
 * on a connection the pooler closed long ago. Production, the night after the speed release: one shop home met 15
 * errors at once (write CONNECTION_CLOSED, a null socket, "terminating connection due to idle-in-transaction timeout").
 * A healthy idle pool has closed every connection by its idle timeout, so a longer silence means a paused instance and
 * the caller drops the pool for a fresh one (src/lib/db/index.ts).
 *
 * Silence is counted from the last query sent or slot taken or given back (`touch`, also every drizzle query inside a
 * transaction). While a slot is held the bar is higher, `busyMs`: a healthy transaction or query is never silent that
 * long (the roles' statement_timeout is 20 s and their idle_in_transaction_session_timeout 30 s, so the database ends
 * one before), and one that is has died with the instance (impact review 2026-12-01: never drop a pool under live work).
 */
export type IdleWatch = { touch: () => void; take: () => void; give: () => void; stale: (now?: number) => number | null }
export function idleWatch(idleMs: number, busyMs: number): IdleWatch {
  let last: number | null = null, held = 0
  return {
    touch: () => { last = Date.now() },
    take: () => { held++; last = Date.now() },
    give: () => { held = Math.max(0, held - 1); last = Date.now() },
    /** The silence in ms when it is past the bar (the pool slept), else null. */
    stale: (now = Date.now()) => {
      if (last === null) return null
      const gap = now - last
      return gap > (held > 0 ? busyMs : idleMs) ? gap : null
    },
  }
}

/**
 * `keepAlive` (Vercel's waitUntil, src/lib/db/index.ts) is handed each query's or transaction's whole life, its wait for
 * a slot included (2026-12-02): a shop home starts about ten background refreshes of its cached reads at once, they
 * queue for the pool's slots, and Vercel paused the instance 20 s after the last query SENT (attachDatabasePool), with
 * the queued ones still waiting. They woke hours later on dead sockets (write CONNECTION_CLOSED, ETIMEDOUT, a statement
 * timeout on set_config). The function now stays up until the pool's work is done.
 */
/** `p`, settled at the latest after `ms` and never rejecting: a hold on the function that a query lost on a dead socket
 *  cannot stretch to maxDuration (impact review 2026-12-02). The timer is cleared when `p` settles first. */
export function capped(p: Promise<unknown>, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const cap = new Promise<void>((r) => { timer = setTimeout(r, ms); (timer as { unref?: () => void }).unref?.() })
  return Promise.race([p.then(() => undefined, () => undefined), cap]).finally(() => clearTimeout(timer))
}

export function onePerConnection<T extends Sql>(sql: T, max: number, watch?: IdleWatch, keepAlive?: (p: Promise<unknown>) => void): T {
  let running = 0
  const waiting: (() => void)[] = []
  const slot = <R>(work: () => Promise<R>): Promise<R> => {
    const p = inSlot(work)
    keepAlive?.(p.then(() => undefined, () => undefined))
    return p
  }
  const inSlot = async <R>(work: () => Promise<R>): Promise<R> => {
    // A freed slot passes straight to the longest waiter (security review): a newcomer never jumps the queue.
    const w = slotWatch.getStore()
    if (running < max) running++
    else { if (w) w.queued = true; await new Promise<void>((r) => waiting.push(r)) }
    if (w && w.grantedAt === null) { w.grantedAt = Date.now(); w.onGrant?.() }
    watch?.take()
    try { return await work() } finally { watch?.give(); const next = waiting.shift(); if (next) next(); else running-- }
  }
  const unsafe = sql.unsafe.bind(sql)
  const held = ((query: string, params?: unknown[], options?: object) => {
    // postgres.js runs a query when it is awaited, so building it here sends nothing yet.
    const pending = unsafe(query, params as never, options as never)
    // postgres.js's own `begin` sends "begin" this way to claim a connection for the transaction: never held.
    if (options && 'onexecute' in options) return pending
    let values = false, once: Promise<unknown> | null = null
    const run = () => (once ??= slot(() => (values ? pending.values() : pending) as unknown as Promise<unknown>))
    const q = {
      values() { values = true; return q },
      then<A, B>(ok?: ((v: unknown) => A | PromiseLike<A>) | null, no?: ((e: unknown) => B | PromiseLike<B>) | null) { return run().then(ok, no) },
      catch<B>(no?: ((e: unknown) => B | PromiseLike<B>) | null) { return run().catch(no) },
      finally(f?: (() => void) | null) { return run().finally(f) },
    }
    return q
  }) as unknown as T['unsafe']
  sql.unsafe = held
  // A transaction holds a connection for its length, so it holds a slot too (tenancy review LOW): otherwise held reads
  // could still ride behind a query on the connection the transaction left them. Its own "begin" passes through above.
  const begin = sql.begin.bind(sql) as (...a: unknown[]) => Promise<unknown>
  sql.begin = ((...a: unknown[]) => slot(() => begin(...a))) as unknown as T['begin']
  return sql
}
