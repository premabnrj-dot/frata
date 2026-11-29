// =============================================================================
// FILE: src/domains/storefront-api/2027-01/policies-map.ts — THE STORE'S POLICY PAGES AS DATA (S5a·6). Pure.
//
// One rendering: each page is `policyDoc` (src/domains/policies/doc.ts), the value the store's policy page and
// Settings' preview draw, mapped field by field. A fact the store has not filled is left out of its paragraph, as on
// the shopper's page; the owner's own words are text runs, never HTML. Every run is clipped to its cap before the parse
// (text(n) refuses, so an over-long fact would otherwise answer 500 for the store), and a page holds at most the
// schema's sections, paragraphs and runs: paragraphs past a section's 40 continue in a section with no heading (a
// shipping page with 50 zones), never dropped while the page has room.
// =============================================================================

import type { z } from 'zod'
import { policyDoc } from '../../policies/doc'
import { POLICY_PAGES, type PolicyFacts, type PolicyPage, type PolicySection, type Piece } from '../../policies/render'
import type * as S from './schemas'
import { POLICY_CAPS } from './schemas'

type Out<T extends z.ZodType> = z.input<T>
type RunOut = Out<typeof S.PolicyRun>
type SectionOut = Out<typeof S.PolicySection>

/** What the mapper reads of the store's cached entry, by name (never the entry spread: a test pins the keys). */
export const POLICIES_IN_KEYS = ['shopName', 'legalName', 'address', 'supportEmail', 'supportPhone', 'grievanceName', 'grievanceRole', 'grievanceEmail',
  'grievancePhone', 'returnKind', 'returnDays', 'refundDays', 'shippingFlat', 'freeShippingAbove', 'dispatchDays', 'metroDays', 'restDays', 'codOn',
  'codMax', 'codCharge', 'pricesIncludeGst', 'sells', 'countsVisits', 'zones', 'offersEkcode', 'overrides', 'policyUpdatedAt'] as const satisfies readonly (keyof PoliciesIn)[]
export type PoliciesIn = PolicyFacts & {
  /** The owner's own words per page (shop_policies.body). */
  overrides: Partial<Record<string, string>>
  /** When each own-words page was last saved (ISO). */
  policyUpdatedAt: Partial<Record<PolicyPage, string>>
}
/** The named pick of a store entry (StoreShop) the mapper reads: nothing else of the row reaches the answer. */
export function policiesIn(s: PoliciesIn): PoliciesIn {
  return Object.fromEntries(POLICIES_IN_KEYS.map((k) => [k, s[k]])) as PoliciesIn
}

const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g
// Format characters (bidi overrides, zero-width spaces) out of a store's typed facts too, as own words' cleanOwnWords
// does; ZWNJ and ZWJ stay (Indic scripts need the two joiners). Security review LOW-2; 2026-12's plain() is unchanged.
const FORMAT = /(?![\u200C\u200D])\p{Cf}/gu
/** A run's text: control and format characters out and cut at its cap, as `plain` does, but its spaces kept: a text
 *  run sits between facts ("Write to " · email · " with your order number"), so trimming it would join the words. */
const clip = (s: string, max: number) => {
  const out = s.replace(CONTROL, '').replace(FORMAT, '').slice(0, max)
  // A cut through an emoji's two halves would answer half a character: the cut moves before it.
  return /[\uD800-\uDBFF]$/.test(out) ? out.slice(0, -1) : out
}
/** A heading cut at its cap in characters (code points), as own.ts's headingOf counts them: an emoji is one. */
const clipHeading = (s: string) => [...clip(s, POLICY_CAPS.headingUnits)].slice(0, POLICY_CAPS.heading).join('').trim()

/** A paragraph's runs: a fact the store has not filled left out, neighbouring text joined, each run clipped, ≤ 20. */
function runsOf(para: readonly Piece[]): RunOut[] {
  const out: RunOut[] = []
  for (const p of para) {
    if ('text' in p) {
      const last = out[out.length - 1]
      if (last?.kind === 'text') last.text += p.text
      else out.push({ kind: 'text', text: p.text })
    } else if (p.value !== null) out.push({ kind: 'fact', fact: p.fact, text: p.value })
  }
  return out.map((r): RunOut => (r.kind === 'text' ? { kind: 'text', text: clip(r.text, POLICY_CAPS.text) } : { kind: 'fact', fact: r.fact, text: clip(r.text, POLICY_CAPS.fact) }))
    .filter((r) => r.text !== '').slice(0, POLICY_CAPS.runs)
}

/** A page's sections within the caps: a section's paragraphs past 40 continue in a section with no heading. */
export function sectionsOut(sections: readonly PolicySection[]): SectionOut[] {
  const out: SectionOut[] = []
  for (const s of sections) {
    const paragraphs = s.paragraphs.map(runsOf).filter((r) => r.length)
    const heading = s.heading === null ? null : clipHeading(s.heading) || null
    for (let i = 0; i === 0 || i < paragraphs.length; i += POLICY_CAPS.paragraphs)
      out.push({ heading: i === 0 ? heading : null, paragraphs: paragraphs.slice(i, i + POLICY_CAPS.paragraphs) })
  }
  return out.slice(0, POLICY_CAPS.sections)
}

const REFUNDS: ReadonlySet<PolicyFacts['returnKind']> = new Set(['exchange_or_refund', 'refund_only'])

/** The store's five policy pages and its returns facts. `inr` formats paise (the console's and the page's formatter). */
export function policiesOut(s: PoliciesIn, origins: { checkout: string }, inr: (paise: number) => string): Out<typeof S.Policies> {
  return {
    policies: POLICY_PAGES.map(([kind, title]) => {
      const doc = policyDoc(kind, s, s.overrides[kind], inr, s.policyUpdatedAt[kind] ?? null)
      return { kind, title, url: `${origins.checkout}/policies/${kind}`, words: doc.words, updatedAt: doc.words === 'own' ? doc.updatedAt : null, sections: sectionsOut(doc.sections) }
    }),
    returns: {
      kind: s.returnKind, days: s.returnDays,
      // The store's own promise (refund_days_min/max), never Razorpay's bank time; null when it offers no refund.
      refundWorkingDays: REFUNDS.has(s.returnKind) ? { min: s.refundDays.min, max: s.refundDays.max } : null,
    },
  }
}
