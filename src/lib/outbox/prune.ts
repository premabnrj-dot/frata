import 'server-only'
import { sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { PRUNE_WINDOW_MS } from '@/domains/infra/replay'

export { PRUNE_WINDOW_MS }

// =============================================================================
// FILE: src/lib/outbox/prune.ts — sent outbox rows and processed webhook events go after 30 days (speed plan 3·6, 3·7)
//
// Through app_prune_done (drizzle/0202), one hour of creation time a call: the backlog from before the last
// PRUNE_DAYS first (normally nothing; after a missed week, 50,000 rows a table a call), then the last PRUNE_DAYS before
// the 30-day line hour by hour, so no statement walks the table or meets the 20 s timeout, and nothing still to send or
// still to process is ever deleted. The database's own clock draws the 30-day line; this one only picks the slices.
// The daily cron (/api/cron/outbox) gives it what time is left; what is not reached goes the next day.
// =============================================================================

/** Days of slices walked behind the 30-day line each run (a cron missed for a day or two is caught up hour by hour). */
export const PRUNE_DAYS = 3
const HOUR = 3_600_000

type Pruned = { outbox_rows: number; webhook_rows: number }
const prune = async (from: Date | null, to: Date) =>
  (await db().execute<Pruned>(sql`select * from app_prune_done(${from?.toISOString() ?? null}::timestamptz, ${to.toISOString()}::timestamptz)`) as unknown as Pruned[])[0]
  ?? { outbox_rows: 0, webhook_rows: 0 }

/** The slices one run walks, oldest first: the backlog (from null) and then hour by hour up to the line. Pure. */
export function pruneSlices(now: number): { from: Date | null; to: Date }[] {
  const line = now - PRUNE_WINDOW_MS, start = line - PRUNE_DAYS * 86_400_000
  const out: { from: Date | null; to: Date }[] = [{ from: null, to: new Date(start) }]
  for (let t = start; t < line; t += HOUR) out.push({ from: new Date(t), to: new Date(Math.min(t + HOUR, line)) })
  return out
}

export async function pruneDone(deadline: number, now = Date.now()): Promise<{ outbox: number; webhooks: number }> {
  let outbox = 0, webhooks = 0
  for (const s of pruneSlices(now)) {
    // The backlog comes back 50,000 at a time: asked again while it is full.
    for (;;) {
      if (Date.now() >= deadline) return { outbox, webhooks }
      const r = await prune(s.from, s.to)
      outbox += r.outbox_rows; webhooks += r.webhook_rows
      if (s.from !== null || (r.outbox_rows < 50_000 && r.webhook_rows < 50_000)) break
    }
  }
  return { outbox, webhooks }
}
