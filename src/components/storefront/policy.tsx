import { FACT_LABEL, type PolicyFacts, type PolicyPage, type PolicySection } from '@/domains/policies/render'
import { policyDoc } from '@/domains/policies/doc'
import { formatInr } from '@/lib/format'
import { paise } from '@/domains/money/paise'

// A shop's policy text, as shoppers read it and as Settings previews it: one
// rendering (storefront review 2026-11-07). In shopper mode a missing fact is
// left out; in the preview it is marked for the merchant to fill.

import { POLICY_TITLE } from './policy-titles'
export { POLICY_TITLE }
const inr = (p: number) => formatInr(paise(p))

/** A page's sections: a heading as <h2>, each paragraph a <p> whose single newlines stay line breaks (own words). Text
 *  only, never markup: an owner's "<script>" is drawn as those characters (S5a·3). */
export function Sections({ sections, shopper = false }: { sections: PolicySection[]; shopper?: boolean }) {
  return (
    <>
      {sections.flatMap((s, i) => [
        ...(s.heading ? [<h2 key={`h${i}`} className="pt-2 text-xl" style={{ fontFamily: 'var(--store-display)' }}>{s.heading}</h2>] : []),
        ...s.paragraphs.map((para, j) => (
          <p key={`${i}-${j}`} className="whitespace-pre-line">{para.map((p, k) => ('text' in p ? <span key={k}>{p.text}</span>
            : p.value === null ? (shopper ? null : <span key={k} className="rounded-sm bg-danger px-1 text-danger-text">add your {FACT_LABEL[p.fact]}</span>)
            : shopper ? <span key={k}>{p.value}</span> : <span key={k} className="rounded-sm bg-store-chip px-0.5">{p.value}</span>))}</p>
        )),
      ])}
    </>
  )
}

/** The body of one policy page: the merchant's own words if they wrote some, else written from Settings (policyDoc). */
export function PolicyBody({ page, facts, override, shopper = false }: { page: PolicyPage; facts: PolicyFacts; override?: string | null; shopper?: boolean }) {
  return <Sections sections={policyDoc(page, facts, override, inr).sections} shopper={shopper} />
}
