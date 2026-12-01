// =============================================================================
// FILE: src/lib/outbox/lanes.ts — how many sends run at once (speed plan 3·6, D8; P5 open since 2026-11-08)
//
// The drain sent one claimed row at a time: at ~200 ms a send that is 5 rows a second per drain, 0.8 on average across
// the 5-minute cron, against ~17 a second at 10× festive peak. Now a drain sends up to AT_ONCE rows together, each
// outside service with its own cap (a provider's limit is per account, so one busy service never takes every slot),
// and rows of one shop that must keep their order (a domain added then removed, a Mux upload then its delete) go one
// after another in claim order. Pure: no I/O, no clock.
// =============================================================================

/** Sends in flight per drain. The pool has 10 slots and a send holds one only for its own short reads and the settle. */
export const AT_ONCE = 8

export type Connector = keyof typeof CONNECTORS
/**
 * Each outside service's cap on sends in flight per drain. The real guard is the provider's own 429, which every sender
 * turns into `Later` (no attempt spent); the cap keeps a drain from walking into it.
 */
export const CONNECTORS = {
  ses: { cap: 6, ordered: false },          // SendEmail (account quota; a 429 is Later)
  'ses-setup': { cap: 1, ordered: false },  // every other SES action: 1 request/s (frata-integrations email.md, 2026-11-11)
  razorpay: { cap: 4, ordered: false },     // a shop's own account; Frrata's billing account for bill:attempt
  mux: { cap: 1, ordered: true },           // POST: a bucket of 20, 1/s per environment (platform.md, 2026-06-03)
  vercel: { cap: 2, ordered: true },        // domains on the project
  github: { cap: 1, ordered: true },        // V2a site.build: one push at a time (a write token, Git Data calls), a store's in order (speed D8)
  whatsapp: { cap: 4, ordered: false },     // a shop's own number (80 msg/s per number)
  photo: { cap: 2, ordered: false },        // fetch + sharp: CPU on this instance
  local: { cap: 4, ordered: false },        // writes in our own database only (a Notice)
  other: { cap: 2, ordered: false },        // a kind not listed here
} as const satisfies Record<string, { cap: number; ordered: boolean }>

const KIND: Record<string, Connector> = {
  'bill:attempt': 'razorpay', 'payment.check': 'razorpay', 'edit.payment': 'razorpay', 'refund.send': 'razorpay', 'refund.check': 'razorpay',
  'domain.add': 'vercel', 'domain.remove': 'vercel',
  'site.build': 'github',
  'review:ask': 'whatsapp',
  'mux.asset.delete': 'mux', 'mux.upload.cancel': 'mux', 'mux.rendition.create': 'mux', 'mux.loop.rendition': 'mux',
  'email.notice': 'ses', 'email.order': 'ses', 'email.tenant': 'ses-setup',
  'photo.fetch': 'photo',
  'edit.remind': 'local',
}
export const connectorOf = (kind: string): Connector => KIND[kind] ?? 'other'

/** Where a row runs: its service's lane and cap, and for an ordered service the chain (one shop's rows, one at a time). */
export function laneOf(row: { kind: string; tenantId: string }): { lane: string; cap: number; chain: string | null } {
  const c = connectorOf(row.kind), { cap, ordered } = CONNECTORS[c]
  return { lane: c, cap, chain: ordered ? `${c}:${row.tenantId}` : null }
}

/**
 * Runs `work` over `items`: at most `atOnce` at a time, at most a lane's cap in one lane, and one at a time in a chain,
 * in the order given (an item waits only for its own lane or chain, never behind another lane's). Resolves once every
 * item has run; a `work` that throws is the caller's to catch (it is logged and the rest go on).
 */
export async function runLanes<T>(items: readonly T[], atOnce: number, place: (item: T) => { lane: string; cap: number; chain: string | null },
  work: (item: T) => Promise<void>, onError: (item: T, err: unknown) => void = () => {}): Promise<void> {
  const waiting = items.map((item) => ({ item, at: place(item) }))
  const live = new Map<string, number>(), chains = new Set<string>()
  let running = 0
  await new Promise<void>((resolve) => {
    const pump = () => {
      for (let i = 0; i < waiting.length && running < atOnce;) {
        const { item, at } = waiting[i]!
        if ((live.get(at.lane) ?? 0) >= at.cap || (at.chain !== null && chains.has(at.chain))) { i++; continue }
        waiting.splice(i, 1)
        running++; live.set(at.lane, (live.get(at.lane) ?? 0) + 1); if (at.chain !== null) chains.add(at.chain)
        void Promise.resolve().then(() => work(item)).catch((e) => onError(item, e)).finally(() => {
          running--; live.set(at.lane, live.get(at.lane)! - 1); if (at.chain !== null) chains.delete(at.chain)
          pump()
        })
      }
      if (running === 0) resolve() // nothing running: nothing waiting can be blocked (a lane or chain frees only by running)
    }
    pump()
  })
}
