import type { Surface, Target } from '@/domains/speed/targets'
import type { Breach } from '@/domains/speed/verdict'

// =============================================================================
// FILE: src/domains/admin/speed-words.ts — how Admin shows a speed number and a missed target (plan 2026-11-29-speed SP·0
// 0·11, 0·12). Staff words (Admin › Speed and Admin › Today). Pure.
// =============================================================================

export const SURFACE_NAMES: Readonly<Record<Surface, string>> = { console: 'Console', admin: 'Frrata Admin', partner: 'Partner workspace', shop: 'Store websites' }

/** A target's number in its unit: 420 ms, 1.4 s, 0.08 (CLS), 4 min, 12. */
export function speedNumber(v: number, unit: Target['unit']): string {
  if (unit === 'cls') return (v / 1000).toFixed(2)
  if (unit === 'count') return String(Math.round(v))
  if (unit === 's') return v < 90 ? `${Math.round(v)} s` : `${Math.round(v / 60)} min`
  return v < 1000 ? `${Math.round(v)} ms` : `${(v / 1000).toFixed(1)} s`
}

/** The numbers behind a verdict: how many events, and from how many stores when it is the median of stores. */
export function countWords(b: Pick<Breach, 'n' | 'shops' | 'topShare' | 'basis' | 'verdict'>): string {
  const n = b.n ?? b.verdict.n
  const events = `${n.toLocaleString('en-IN')} ${n === 1 ? 'event' : 'events'}`
  if (b.basis !== 'median_of_shops' || b.shops === null || b.shops === undefined) return events
  const top = b.topShare ? `, the busiest ${Math.round(b.topShare * 100)}%` : ''
  return `${events} from ${b.shops} ${b.shops === 1 ? 'store' : 'stores'}${top}`
}

/** A missed target, as one Today line: "Console: click to the new page’s content is 1.4 s (target 500 ms)". */
export function breachWords(b: Breach): { title: string; line: string } {
  const t = b.target, v = b.verdict
  const measure = /^[A-Z][a-z]/.test(t.measure) ? t.measure.charAt(0).toLowerCase() + t.measure.slice(1) : t.measure
  const p75 = v.p75 === null ? '' : ` is ${speedNumber(v.p75, t.unit)}`
  return {
    title: `${SURFACE_NAMES[b.surface]}: ${measure}${p75} (target ${speedNumber(t.good, t.unit)})`,
    line: `${Math.floor((v.inside ?? 0) * 100)}% inside ${speedNumber(t.limit, t.unit)} · ${countWords(b)} · last 28 days`,
  }
}
