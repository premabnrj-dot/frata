import { FACT_LABEL, type PolicyFacts, type PolicyPage, type PolicySection } from '@/domains/policies/render'
import { policyDoc } from '@/domains/policies/doc'
import { waLink } from '@/domains/settings/whatsapp'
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
            // A preview marks each fact the settings fill with a dotted accent underline (S5a·4, as drawn).
            : shopper ? <span key={k}>{p.value}</span> : <span key={k} data-fact={p.fact} className="underline decoration-store-accent decoration-dotted decoration-2 underline-offset-4">{p.value}</span>))}</p>
        )),
      ])}
    </>
  )
}

/** The body of one policy page: the merchant's own words if they wrote some, else written from Settings (policyDoc). */
export function PolicyBody({ page, facts, override, shopper = false }: { page: PolicyPage; facts: PolicyFacts; override?: string | null; shopper?: boolean }) {
  return <Sections sections={policyDoc(page, facts, override, inr).sections} shopper={shopper} />
}

/** One policy page as the store draws it (PolicyView) and as Settings › Policies previews it in the brand (S5a·4): the
 *  title, Contact's own line and its Chat on WhatsApp, then the body. */
export function PolicyArticle({ page, facts, override, whatsapp, line, shopper = false, className = '' }: { page: PolicyPage; facts: PolicyFacts
  override?: string | null; whatsapp?: string | null; line?: string | null; shopper?: boolean; className?: string }) {
  const wa = page === 'contact' ? waLink(whatsapp) : null
  return (
    <article className={`${className} ck-col max-w-3xl space-y-4 py-10 leading-relaxed [overflow-wrap:anywhere]`}>
      <h1 className="ck-h1 text-3xl" style={{ fontFamily: 'var(--store-display)' }}>{POLICY_TITLE[page]}</h1>
      {page === 'contact' && line && <p className="text-lg text-store-sub">{line}</p>}
      {wa && <p><a className="store-btn inline-flex min-h-11 items-center gap-2 rounded-[var(--store-radius)] bg-store-button px-5 text-sm font-medium text-store-on-button" href={wa} rel="noopener">Chat on WhatsApp</a></p>}
      <PolicyBody page={page} facts={facts} override={override} shopper={shopper} />
    </article>
  )
}
