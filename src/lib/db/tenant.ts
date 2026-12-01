import 'server-only'
import { sql } from 'drizzle-orm'
import { db, poolReleased, type Tx } from './index'
import { DB_PIPELINE_TENANT } from '@/lib/env'

// =============================================================================
// FILE: src/lib/db/tenant.ts
//
// THE ONLY WAY TO TOUCH A MERCHANT'S ROWS (ADR-0002). Opens a transaction, sets
// `app.tenant_id` for THAT TRANSACTION ONLY (set_config's third argument), and
// hands the callback the transaction. The row policies read it; outside this,
// a tenant table returns nothing.
//
// ⚠️ TRANSACTION-LOCAL, NEVER SESSION. The pooler hands one connection to many
// requests; a session-level SET would leak one merchant's id into the next
// request on that connection. set_config(…, true) ends with the transaction.
//
// The tenant id comes from requireMember(), the storefront host lookup, or a
// storefront key resolved inside apiRequest() on the API host (ADR-0018) —
// never from an id in a URL, a form field or a request body.
// =============================================================================

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function withTenant<T>(tenantId: string, work: (tx: Tx) => Promise<T>, opts?: { snapshot?: boolean }): Promise<T> {
  // A shop id that isn't one is a bug upstream (2026-11-09: the outbox handed senders `undefined`); never run with it.
  if (typeof tenantId !== 'string' || !UUID.test(tenantId)) throw new Error('withTenant: not a shop id')
  try {
    return await withTenantTx(tenantId, work, opts)
  } finally {
    poolReleased() // the connection is back in the pool (attachDatabasePool, src/lib/db/index.ts)
  }
}

/**
 * ⚠️ BEHIND A SWITCH, OFF BY DEFAULT (impact review 2026-11-30): DB_PIPELINE_TENANT (src/lib/env.ts). Off, the setting
 * is sent and awaited first, as before 1·7b. On, it rides in front of the first read (below). Proved on Postgres
 * through a recording proxy, not yet through Supavisor's transaction mode, where frata-gotchas row 29 lost pipelined
 * answers OUTSIDE a transaction: the owner turns it on after a watched check against the real pooler (docs/setup.md).
 *
 * THE SETTING RIDES IN FRONT OF THE FIRST READ, NOT BEFORE IT (speed plan 1·7b, 2026-11-29). With `prepare: false`
 * postgres.js describes every statement that has a parameter first (Parse + Describe, a round trip, then Bind +
 * Execute, another) and sends nothing behind it meanwhile; a statement with none goes in one message and the next can
 * follow it on the wire. So the shop's id goes in as a literal (it matched UUID above: hex and dashes, nothing to
 * escape), the statement is started before `work` runs, and the first read is sent behind it on the same connection.
 * Postgres runs a connection's statements in order, so that read already sees the setting. Measured through a proxy
 * adding 5 ms each way: set_config + one read went from 6.5 round trips (64.8 ms) to 4.3 (43.2 ms). If the setting
 * failed, every later statement fails with it and postgres.js rethrows the first error: work never runs unscoped.
 * Proof: src/lib/db/__tests__/tenant-pipeline.int.test.ts.
 */
function withTenantTx<T>(tenantId: string, work: (tx: Tx) => Promise<T>, opts?: { snapshot?: boolean }): Promise<T> {
  return db().transaction(async (tx) => {
    if (!DB_PIPELINE_TENANT) {
      await tx.execute(sql`select set_config('app.tenant_id', ${tenantId}, true)`)
      return work(tx)
    }
    // `.then` is what sends a drizzle statement: called here, synchronously, so it is queued before work's first read.
    const scoped = new Promise<unknown>((ok, no) => { tx.execute(sql.raw(`select set_config('app.tenant_id', '${tenantId}', true)`)).then(ok, no) })
    const [out] = await Promise.all([work(tx), scoped])
    return out
    // snapshot: one read-only view for every statement (repeatable read), for a page whose numbers must agree (Home, U·4).
  }, opts?.snapshot ? { isolationLevel: 'repeatable read', accessMode: 'read only' } : undefined)
}
