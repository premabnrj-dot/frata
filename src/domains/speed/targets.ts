// =============================================================================
// FILE: src/domains/speed/targets.ts — THE SPEED TARGETS, the one table (owner, 2026-11-29; spec
// docs/specs/2026-11-29-speed.md, plan docs/plans/2026-11-29-speed.md SP·0 0·1). Admin › Speed, Admin › Today and the
// gates read this; frata-architecture's reference/speed.md points here and repeats no number. Pure.
//
// A target is met over its window (28 days) when BOTH hold (one rule for every row, verdict.ts): the p75 is at or under
// `good`, and at least 95 % of the events fall inside `limit`. CLS is kept in thousandths, as the beacon sends it.
// =============================================================================

/** Where a number is measured. Console, Admin and the partner workspace are signed-in; shop is every shop host. */
export const SURFACES = ['console', 'admin', 'partner', 'shop'] as const
export type Surface = (typeof SURFACES)[number]
export const SIGNED_IN = ['console', 'admin', 'partner'] as const satisfies readonly Surface[]
export type SignedInSurface = (typeof SIGNED_IN)[number]

/**
 * What a browser reports. lcp, inp, cls, ttfb, fcp: Web Vitals (cls ×1000). nav: a click to the new page's content
 * ([data-page-ready], never a skeleton). bag, pay: the shop's marks (frrata:add-to-bag, frrata:pay).
 */
export const PERF_METRICS = ['lcp', 'inp', 'cls', 'ttfb', 'fcp', 'nav', 'bag', 'pay'] as const
export type PerfMetric = (typeof PERF_METRICS)[number]

/** Where a target's numbers come from: the browser reporter and beacon (rollups in the visits database), Vercel's
 *  per-route server times, the main database's statements, the outbox and webhooks, or the lab only. */
export type TargetSource = 'browser' | 'vercel' | 'database' | 'background' | 'lab'

export type Target = {
  id: string
  who: string
  measure: string
  /** p75 at or under this. */
  good: number
  /** 95 % of events inside this. */
  limit: number
  unit: 'ms' | 'cls' | 's' | 'count'
  surfaces: readonly Surface[]
  /** The browser metric it reads, when its source is the browser. */
  metric: PerfMetric | null
  source: TargetSource
}

/** In the order Admin › Speed shows them. */
export const TARGETS: readonly Target[] = [
  { id: 'inp', who: 'Everyone', measure: 'Click to first visible change (INP)', good: 100, limit: 200, unit: 'ms', surfaces: SURFACES, metric: 'inp', source: 'browser' },
  { id: 'nav', who: 'Stores, partners, staff', measure: 'Click to the new page’s content', good: 500, limit: 1000, unit: 'ms', surfaces: SIGNED_IN, metric: 'nav', source: 'browser' },
  { id: 'save', who: 'Stores, partners, staff', measure: 'A save shown', good: 100, limit: 300, unit: 'ms', surfaces: SIGNED_IN, metric: null, source: 'lab' },
  { id: 'server', who: 'Stores, partners, staff', measure: 'Our time to answer a page', good: 150, limit: 400, unit: 'ms', surfaces: SIGNED_IN, metric: null, source: 'vercel' },
  { id: 'lcp', who: 'Shoppers (390 px, 4G)', measure: 'LCP', good: 2000, limit: 2500, unit: 'ms', surfaces: ['shop'], metric: 'lcp', source: 'browser' },
  { id: 'cls', who: 'Shoppers (390 px, 4G)', measure: 'CLS', good: 50, limit: 100, unit: 'cls', surfaces: ['shop'], metric: 'cls', source: 'browser' },
  { id: 'ttfb', who: 'Shoppers (390 px, 4G)', measure: 'TTFB', good: 400, limit: 800, unit: 'ms', surfaces: ['shop'], metric: 'ttfb', source: 'browser' },
  { id: 'bag', who: 'Shoppers', measure: 'Add to bag shown', good: 100, limit: 200, unit: 'ms', surfaces: ['shop'], metric: 'bag', source: 'browser' },
  { id: 'pay', who: 'Shoppers', measure: 'Pay tapped to Razorpay open', good: 1000, limit: 2000, unit: 'ms', surfaces: ['shop'], metric: 'pay', source: 'browser' },
  { id: 'statement', who: 'Database', measure: 'A statement p95', good: 50, limit: 100, unit: 'ms', surfaces: SIGNED_IN, metric: null, source: 'database' },
  { id: 'statements', who: 'Database', measure: 'Statements per page', good: 12, limit: 20, unit: 'count', surfaces: SIGNED_IN, metric: null, source: 'lab' },
  { id: 'outbox', who: 'Background', measure: 'Oldest message waiting', good: 60, limit: 300, unit: 's', surfaces: [], metric: null, source: 'background' },
  { id: 'webhook', who: 'Background', measure: 'An update from a service, applied', good: 30, limit: 300, unit: 's', surfaces: [], metric: null, source: 'background' },
]

/** The window a verdict is judged over. */
export const TARGET_WINDOW_DAYS = 28
/** Fewer events than this in the window: no verdict (a quiet route is not a slow one). */
export const MIN_SAMPLES = 20
/** The share of events that must fall inside the limit. */
export const INSIDE_SHARE = 0.95

export const targetOf = (id: string): Target | undefined => TARGETS.find((t) => t.id === id)
