'use client'

import Link from 'next/link'
import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Badge } from '@/components/ui/badge'
import { Banner } from '@/components/ui/banner'
import { Button, button } from '@/components/ui/button'
import { InfoTip } from '@/components/ui/info-tip'
import { Section } from '@/components/layout/section'
import { Facts } from '@/components/data/facts'
import { Money } from '@/components/data/numeric'
import { FieldError, errorId, useErrorSummary } from '@/components/ui/field-error'
import { LeaveDialog, SaveBar, useLeaveGuard } from '@/components/ui/unsaved'
import { useToast } from '@/components/ui/toast'
import { announce } from '@/components/shell/announce'
import { PolicyArticle } from '@/components/storefront/policy'
import { PolicyPreview } from '@/components/shop-preview/policy-preview'
import { BrandFooter, BrandHeader, brandStyle, type BrandFacts } from '@/components/storefront/brand-parts'
import { BRAND_CSS } from '@/lib/storefront/brand-css'
import type { ShopFacts } from '@/components/shop-preview/previews'
import type { BrandRecord } from '@/domains/brand/record'
import type { CheckoutDesign } from '@/domains/brand/checkout'
import { paise } from '@/domains/money/paise'
import { formatInr } from '@/lib/format'
import { POLICY_PAGES, policyState, renderPolicy, FACT_LABEL, type PolicyPage } from '@/domains/policies/render'
import { POLICY_TITLE } from '@/components/storefront/policy-titles'
import { OWN_LIMITS, ownProblem } from '@/domains/policies/own'
import { refundTimeWords } from '@/domains/orders/refund-time'
import { draftPatch, REFUND_KINDS, sectionFor, type Values } from '@/domains/settings/sections'
import { OWNER_ONLY_WORDS } from '@/domains/settings/owner-only'
import { saveSection, savePolicyText } from '../actions'
import { FieldInput } from './field-input'
import { LockedFacts } from './locked-facts'

// =============================================================================
// FILE: settings/_components/policies-form.tsx — SETTINGS › POLICIES AS DRAWN (S5a·4; plan
// docs/plans/2026-11-29-s5a-policies-and-checkout.md § S5a·4, mockup docs/mockups/2026-11-29-studio-core.html #policies).
// Its own file, loaded with next/dynamic from settings-form.tsx, so Settings' other pages never carry it (speed review
// M3). The picked page is the screen: its title and chip, "From your settings" with Change, Your words when the owner
// writes their own, the Returns fields on Returns, and the page beside it as the store draws it (in the brand on a
// code-site store, the theme's preview otherwise). One save bar saves the fields and every page's words.
// =============================================================================

const inr = (p: number) => formatInr(paise(p))
const TEXT_ID = 'f-own-words'
/** Where a fact on each page is set, for Change (Returns: the fields below it). */
const SET_IN: Record<PolicyPage, string | null> = { returns: null, shipping: '/console/settings/shipping', privacy: '/console/settings/business', terms: '/console/settings/business', contact: '/console/settings/contact' }

export type PolicyLook = { record: BrandRecord; design: CheckoutDesign; facts: BrandFacts }

/** The page's words as the text an owner starts from: a heading as "# Heading" (ownSections reads it back). */
const asText = (page: PolicyPage, f: ShopFacts) =>
  renderPolicy(page, f, inr).flatMap((s) => [...(s.heading ? [`# ${s.heading}`] : []),
    ...s.paragraphs.map((para) => para.map((p) => ('text' in p ? p.text : p.value ?? `[${FACT_LABEL[p.fact]}]`)).join(''))]).join('\n\n')

const notSet = <span className="text-muted-foreground">Not set</span>
const val = (s: string) => (s.trim() ? s : notSet)

/** The facts each page states, as the card "From your settings" lists them (plan § Words). */
function factRows(page: PolicyPage, f: ShopFacts): [React.ReactNode, React.ReactNode][] {
  const grievance: [React.ReactNode, React.ReactNode] = [<span key="g" className="inline-flex items-center">Grievance officer<InfoTip about="grievance officer">Set in Settings › Contact.</InfoTip></span>, val(f.grievanceName)]
  const legal: [React.ReactNode, React.ReactNode] = ['Legal name', val(f.legalName)]
  switch (page) {
    case 'returns': {
      const within = <>within <span className="font-num">{f.returnDays}</span> days</>
      const refunds = (REFUND_KINDS as readonly string[]).includes(f.returnKind)
      return [
        ['Returns', f.returnKind === 'none' ? 'None' : f.returnKind === 'exchange_or_refund' ? <>Returns or exchanges {within}</> : f.returnKind === 'exchange_only' ? <>Exchanges {within}</> : <>Returns {within}</>],
        ...(refunds ? [['Refund time', <span key="r" className="font-num">{refundTimeWords(f.refundDays)}</span>], ['Refund to', `The way they paid, sent within ${refundTimeWords(f.refundDays)}`]] as [React.ReactNode, React.ReactNode][] : []),
        grievance,
      ]
    }
    case 'shipping':
      return [
        ['Dispatch', <>Within <span className="font-num">{f.dispatchDays}</span> {f.dispatchDays === 1 ? 'day' : 'days'}</>],
        ['Delivery', <>Up to <span className="font-num">{f.metroDays}</span> days to metros, <span className="font-num">{f.restDays}</span> elsewhere</>],
        ['Shipping', f.shippingFlat ? <><Money paise={paise(f.shippingFlat)} />{f.freeShippingAbove ? <> · free above <Money paise={paise(f.freeShippingAbove)} /></> : null}</> : 'Free'],
        ['Pay on delivery', !f.codOn ? 'Off' : <>{f.codMax ? <>Up to <Money paise={paise(f.codMax)} /></> : 'On'}{f.codCharge ? <> · <Money paise={paise(f.codCharge)} /> charge</> : null}</>],
      ]
    case 'privacy': return [legal, grievance, ['Grievance email', val(f.grievanceEmail)]]
    case 'terms': return [legal, ['Registered address', val(f.address)], ['Prices', f.pricesIncludeGst ? 'Include GST' : 'GST added at checkout']]
    case 'contact': return [['Customer care', val([f.supportEmail, f.supportPhone].filter((x) => x.trim()).join(' · '))], grievance]
  }
}

export function PoliciesForm({ head, initial, version: startVersion, facts, overrides, lock, policyLook }: {
  head: React.ReactNode
  initial: Values
  version: number
  facts: ShopFacts
  overrides: Record<string, string>
  lock: { whole: true } | { whole: false; fields: readonly string[] } | null
  policyLook: PolicyLook | null
}) {
  const section = sectionFor('policies')!
  const router = useRouter()
  const toast = useToast()
  const [pending, start] = useTransition()
  const [page, setPage] = useState<PolicyPage>('returns')
  const [saved, setSaved] = useState(initial)
  const [values, setValues] = useState(initial)
  const [version, setVersion] = useState(startVersion)
  // The pages in the owner's own words as saved, and the words being written (a page absent: not open).
  const [own, setOwn] = useState<Record<string, string>>(overrides)
  const [drafts, setDrafts] = useState<Partial<Record<PolicyPage, string>>>(() => Object.fromEntries(Object.entries(overrides)) as Partial<Record<PolicyPage, string>>)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [attempt, setAttempt] = useState(0)
  const formRef = useRef<HTMLFormElement>(null)
  const textRef = useRef<HTMLTextAreaElement>(null)
  const switchRef = useRef<HTMLButtonElement>(null)
  const fieldsRef = useRef<HTMLHeadingElement>(null)
  const [focusText, setFocusText] = useState(false)
  useErrorSummary(errors, { attempt, scope: formRef })
  const readOnly = !!lock?.whole

  const fieldChanges = Object.keys(values).filter((k) => JSON.stringify(values[k]) !== JSON.stringify(saved[k])).length
  const wordChanges = POLICY_PAGES.filter(([k]) => drafts[k] !== undefined && drafts[k] !== own[k]).map(([k]) => k)
  const changes = fieldChanges + wordChanges.length
  const dirty = changes > 0
  const guard = useLeaveGuard(dirty)

  const preview: ShopFacts = useMemo(() => {
    const p = draftPatch(section, values) as Partial<ShopFacts> & { refundDaysMin?: number; refundDaysMax?: number }
    const { refundDaysMin, refundDaysMax, ...rest } = p
    return { ...facts, ...rest, ...(refundDaysMin && refundDaysMax ? { refundDays: { min: refundDaysMin, max: refundDaysMax } } : {}) }
  }, [section, values, facts])

  const draft = drafts[page]
  const writing = draft !== undefined
  const state = policyState(page, preview, writing ? draft : own[page], inr)
  const title = POLICY_TITLE[page]

  useEffect(() => { if (focusText) { textRef.current?.focus(); setFocusText(false) } }, [focusText])
  // Ctrl/⌘+S presses the save bar's own button, as every settings page does.
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 's' || e.altKey || e.shiftKey) return
      e.preventDefault()
      if (e.isComposing || document.querySelector('dialog:modal')) return
      root.current?.querySelector<HTMLButtonElement>('button[data-save-bar]:not(:disabled)')?.click()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const [mac, setMac] = useState(false)
  useEffect(() => { setMac(/Mac|iPhone|iPad/.test(navigator.platform)) }, [])

  const set = (k: string, v: string | boolean) => { setValues((x) => ({ ...x, [k]: v })); setErrors((e) => { const { [k]: _, ...rest } = e; return rest }) }
  const setText = (t: string) => { setDrafts((d) => ({ ...d, [page]: t })); setErrors((e) => { const { [TEXT_ID]: _, ...rest } = e; return rest }) }
  const reload = { label: 'Reload', run: () => window.location.reload() }
  const lockedRefusal = (error: string) => toast.error(error, { sub: OWNER_ONLY_WORDS.nothingChanged, action: reload })

  function write() {
    setDrafts((d) => ({ ...d, [page]: asText(page, preview) }))
    setFocusText(true)
    announce('Your own words')
  }

  function followSettings() {
    const before = own[page]
    if (before === undefined) { setDrafts((d) => { const { [page]: _, ...rest } = d; return rest }); switchRef.current?.focus(); return }
    const p = page
    start(async () => {
      const r = await savePolicyText(p, null)
      if (!r.ok) { if (r.locked) lockedRefusal(r.error); else toast.error(r.error); return }
      setOwn((o) => { const { [p]: _, ...rest } = o; return rest })
      setDrafts((d) => { const { [p]: _, ...rest } = d; return rest })
      switchRef.current?.focus()
      toast.ok('Following your settings again.', { undo: async () => {
        const u = await savePolicyText(p, before)
        if (u.ok) { setOwn((o) => ({ ...o, [p]: before })); setDrafts((d) => ({ ...d, [p]: before })); router.refresh() }
        return u.ok ? { ok: true } : { ok: false, error: u.error }
      } })
      router.refresh()
    })
  }

  function save() {
    // Words checked here as the save checks them: the mistake at the textarea, what was typed kept.
    const bad = wordChanges.map((k) => [k, ownProblem(drafts[k]!)] as const).find(([, p]) => p)
    if (bad) { setPage(bad[0]); setErrors({ [TEXT_ID]: bad[1]! }); setAttempt((a) => a + 1); return }
    start(async () => {
      if (fieldChanges) {
        const r = await saveSection(section.key, values, version)
        if (!r.ok) {
          const fields = r.errors ?? {}
          setErrors(fields)
          if (Object.keys(fields).length) { setAttempt((a) => a + 1); return }
          if (r.locked) lockedRefusal(r.error); else toast.error(r.error, r.conflict ? { action: reload } : undefined)
          return
        }
        setSaved(values); setVersion(r.version)
      }
      for (const k of wordChanges) {
        const body = drafts[k]!
        const r = await savePolicyText(k, body)
        if (!r.ok) {
          if (r.field) { setPage(k); setErrors({ [TEXT_ID]: r.error }); setAttempt((a) => a + 1) }
          else if (r.locked) lockedRefusal(r.error)
          else toast.error(r.error)
          return
        }
        setOwn((o) => ({ ...o, [k]: body.trim() }))
        setDrafts((d) => ({ ...d, [k]: body.trim() }))
      }
      setErrors({})
      toast.ok('Saved.')
      router.refresh()
    })
  }

  function change() {
    const h = fieldsRef.current
    if (!h) return
    h.focus({ preventScroll: true })
    h.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' })
  }

  const rows = factRows(page, preview)
  const fields = section.blocks[0]!.fields.filter((f) => !f.showIf || f.showIf.in.includes(String(values[f.showIf.key] ?? '')))
  const err = errors[TEXT_ID]
  const describedBy = [err ? errorId(TEXT_ID) : null, 'own-words-hint', 'own-words-count'].filter(Boolean).join(' ')
  const shownWords = writing ? draft : own[page]

  const article = <PolicyArticle page={page} facts={preview} override={shownWords} whatsapp={facts.whatsapp} />
  const previewEl = policyLook ? (
    <div data-store-theme="" data-brand="" className={`overflow-hidden rounded-lg border border-border bg-store-paper text-store-ink`} style={brandStyle(policyLook.record)}>
      {/* A constant (brand-css.ts): nothing typed by a merchant reaches it. */}
      <style dangerouslySetInnerHTML={{ __html: BRAND_CSS }} />
      <BrandHeader record={policyLook.record} design={policyLook.design} name={policyLook.facts.shopName} home="#" />
      <div className="bf-main px-4 text-sm">{article}</div>
      <BrandFooter facts={policyLook.facts} rows={policyLook.design.rows} />
    </div>
  ) : <PolicyPreview f={preview} page={page} override={shownWords} />

  return (
    <div ref={root}>
      {head}
      <nav aria-label="Policy pages" className="mt-3 flex gap-1 overflow-x-auto border-b border-border">
        {POLICY_PAGES.map(([k, label]) => (
          <button key={k} type="button" aria-current={page === k ? 'page' : undefined} onClick={() => { setPage(k); setErrors({}) }}
            className={`-mb-px min-h-11 shrink-0 border-b-2 px-3 text-sm font-medium md:min-h-9 ${page === k ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>{label}</button>
        ))}
      </nav>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <h2 className="text-title font-semibold">{title}</h2>
        <Badge tone={writing || own[page] ? 'warn' : 'ok'}>{writing || own[page] ? 'Your own words' : 'Follows your settings'}</Badge>
        {state.gaps.length > 0 && <Badge tone="warn">Missing details</Badge>}
      </div>
      {state.gaps.length > 0 && <p className="mt-1 text-label text-warn-text">Needs: {state.gaps.join(', ')}</p>}
      {state.ekcodeMissing && <p className="mt-1 text-label text-warn-text">Add a line saying your checkout offers EkCode.</p>}

      <div className="mt-4 grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
        <form ref={formRef} className="space-y-4" noValidate onSubmit={(e) => { e.preventDefault(); if (dirty) save() }}>
          <Section title="From your settings" action={readOnly ? null : SET_IN[page]
            ? <Link href={SET_IN[page]!} className={button({ variant: 'ghost', size: 'sm' })}>Change</Link>
            : <Button type="button" variant="ghost" size="sm" onClick={change}>Change</Button>}>
            <Facts className="grid-cols-[120px_minmax(0,1fr)] md:grid-cols-[160px_minmax(0,1fr)]" rows={rows} />
            {writing && (
              <div className="space-y-2 border-t border-line-soft pt-4">
                <div className="flex items-center"><label htmlFor={TEXT_ID} className="text-sm font-medium">Your words</label>
                  <InfoTip about="your words">A blank line starts a paragraph. A line starting with # is a heading.</InfoTip></div>
                <textarea ref={textRef} id={TEXT_ID} rows={10} value={draft} onChange={(e) => setText(e.target.value)} readOnly={readOnly}
                  aria-invalid={!!err || undefined} aria-describedby={describedBy}
                  className="w-full rounded-md border border-input bg-card px-3 py-2 text-sm leading-relaxed aria-invalid:border-danger-text" />
                <FieldError name={TEXT_ID} message={err} />
                <div className="flex flex-wrap justify-between gap-2 text-label text-muted-foreground">
                  <span id="own-words-hint">Start a line with # for a heading.</span>
                  <span id="own-words-count" className="font-num">{draft.length}/{OWN_LIMITS.chars}</span>
                </div>
                <Banner tone="warn" title="These words stop following your settings." />
              </div>
            )}
            {!readOnly && (
              <div>
                <Button ref={switchRef} type="button" variant="secondary" busy={pending} onClick={writing ? followSettings : write}>{writing ? 'Use my settings again' : 'Write your own words'}</Button>
              </div>
            )}
          </Section>
          {page === 'returns' && (
            <Section>
              <h2 ref={fieldsRef} tabIndex={-1} className="text-section font-semibold outline-none">Returns</h2>
              {readOnly
                ? <LockedFacts fields={fields} values={values} chip />
                : <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {fields.map((f) => <FieldInput key={f.key} f={f} value={values[f.key]} error={errors[f.key]} onChange={(v) => set(f.key, v)} />)}
                  </div>}
            </Section>
          )}
          <button type="submit" hidden />
        </form>
        <aside className="lg:sticky lg:top-16">
          <div inert role="region" aria-label={`Preview of ${title}`}>{previewEl}</div>
        </aside>
      </div>

      {dirty && !readOnly && <SaveBar placement="bottom" keys={mac ? '⌘S' : 'Ctrl+S'} count={changes} pending={pending} onSave={save}
        onDiscard={() => { setValues(saved); setDrafts(Object.fromEntries(Object.entries(own)) as Partial<Record<PolicyPage, string>>); setErrors({}) }} />}
      <LeaveDialog open={!!guard.leaveTo} what={section.title} onStay={guard.stay} onLeave={() => guard.leave(() => { setSaved(values); setDrafts(Object.fromEntries(Object.entries(own)) as Partial<Record<PolicyPage, string>>) })} />
    </div>
  )
}
