'use client'

import Link from 'next/link'
import dynamic from 'next/dynamic'
import { button } from '@/components/ui/button'
import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { InfoTip } from '@/components/ui/info-tip'
import { LeaveDialog, SaveBar, useLeaveGuard } from '@/components/ui/unsaved'
import { useErrorSummary } from '@/components/ui/field-error'
import { useToast } from '@/components/ui/toast'
import {
  BrandPreview, CheckoutPreview, FooterPreview, InvoicePreview, type ShopFacts,
} from '@/components/shop-preview/previews'
import { STORE_FONT_VARS } from '@/components/shop-preview/fonts'
import type { PolicyLook } from './policies-form'
import { draftPatch, sectionFor, type Field, type Values } from '@/domains/settings/sections'
import { saveSection } from '../actions'
import { ShopLogo } from './shop-logo'
import { UnratedNotice } from './unrated'
import type { Unrated } from '@/domains/tax/rates'
import { Section } from '@/components/layout/section'
import { announce } from '@/components/shell/announce'
import type { PinSuggestion } from '@/domains/orders/pin-suggest'
import { FieldInput } from './field-input'
import { Badge } from '@/components/ui/badge'
import { OWNER_ONLY_WORDS, type AskPage } from '@/domains/settings/owner-only'
import { AskOwner } from './ask-owner'
import type { Tile } from '@/domains/catalogue/packs'
import { settle } from '@/lib/settle'
// Only the Policies section draws the five pages (their templates are the heaviest part of this page): loaded when shown.
// Store details only: the Pickup PIN code field and its city lookup (O1·5), kept out of every other page's first load.
const PincodeField = dynamic(() => import('./pincode-field').then((m) => m.PincodeField))
// Store details only: What you sell's tiles and its own save (C1b·4); the tiles themselves come from the server.
const SellField = dynamic(() => import('./sell-field').then((m) => m.SellField), {
  // The card's height while its script loads, so the page below does not jump.
  loading: () => <Section flush className="h-[22rem] max-md:h-[26rem]" />,
})
// Only a partner of a store with an owner sees locked fields (PP1): drawn on the server, its script loads when shown.
const LockedFacts = dynamic(() => import('./locked-facts').then((m) => m.LockedFacts))
// Settings › Policies is its own form (S5a·4, speed review M3): loaded only on that page, at the height it draws, so the
// page below does not jump while its script loads (the console has no loading.tsx).
const PoliciesForm = dynamic(() => import('./policies-form').then((m) => m.PoliciesForm), {
  // Busy, with the card's lines drawn (design-system review 3); a chunk that fails to load falls to console/error.tsx.
  // The lines are ui/empty's Skeleton drawn here: importing it brings every pictogram into this page's first load.
  loading: () => (
    <div aria-busy="true">
      <span role="status" className="sr-only">Loading policies</span>
      <Section className="mt-4 h-[36rem] max-md:h-[44rem]">
        <div aria-hidden="true" className="grid gap-2">
          {[30, 70, 55, 62, 40].map((w, i) => <i key={i} className="block h-3 rounded-sm bg-line-soft" style={{ width: `${w}%` }} />)}
        </div>
      </Section>
    </div>
  ),
})
const ContactPreview = dynamic(() => import('@/components/shop-preview/policy-preview').then((m) => m.ContactPreview))
// Pay on delivery's preview only: its script loads when drawn, as the policy previews do (speed 1·5 took this page past
// its pin by 0.3 kB).
const CodPreview = dynamic(() => import('./cod-preview').then((m) => m.CodPreview))
// Invoices and slips only: the paper logo's upload (1.5 kB), its card's height while its script loads.
const DocLogo = dynamic(() => import('./doc-logo').then((m) => m.DocLogo), { loading: () => <Section flush className="h-[9.5rem]" /> })

/**
 * One settings page: the fields its section defines, ONE explicit save, an
 * "Unsaved changes" bar on the first edit, a guard on leaving, and the shop
 * beside it as shoppers will see it (frata-design-language § Phase 1).
 */
export function SettingsForm(props: Parameters<typeof SectionForm>[0] & {
  /** Policies on a code-site store: the brand its preview draws in (null: a theme store keeps the theme's preview). */
  policyLook?: PolicyLook | null
}) {
  const { policyLook = null, ...rest } = props
  if (props.sectionKey === 'policies') {
    return <PoliciesForm head={props.head} initial={props.initial} version={props.version} facts={props.facts} overrides={props.overrides} lock={props.lock ?? null} policyLook={policyLook} tenantId={props.tenantId} />
  }
  return <SectionForm {...rest} />
}

function SectionForm({ sectionKey, head, initial, version: startVersion, facts, fiscalYear, tenantId, unrated = null, held = [], suggest = null, lock = null, ask = null, place = null, sell = null }: {
  sectionKey: string
  /** The page's head (Settings › group, title, the group's tabs): drawn by the server page. */
  head: React.ReactNode
  initial: Values
  version: number
  facts: ShopFacts
  fiscalYear: string
  overrides: Record<string, string>
  /** For an upload's path (Settings › Invoices and slips' logo). */
  tenantId: string
  /** Taxes: live products checkout refuses for want of a GST rate (null: the shop charges no GST). */
  unrated?: Unrated | null
  /** Fields another app sets now (Delivery Zones while usable): left out here, with one link to where they are set. */
  held?: readonly string[]
  /** Pay on delivery: one PIN code its returns suggest taking off (pin-suggest.ts), or none. */
  suggest?: PinSuggestion | null
  /** PP1 (src/domains/settings/owner-only.ts): this page locked whole, or these fields, for this person; drawn as facts. */
  lock?: { whole: true } | { whole: false; fields: readonly string[] } | null
  /** Ask the owner, where a block holds it (Contact's grievance officer); a whole page's sits in the header. */
  ask?: { page: AskPage; asked: boolean } | null
  /** Store details: the saved pickup PIN code's city and state, read with the page (O1·5). */
  place?: { city: string; state: string } | null
  /** Store details' What you sell (C1b·4): the registry's tiles and, per pack, the products its charts are on. */
  sell?: { tiles: readonly Tile[]; inUse: Readonly<Record<string, number>> } | null
}) {
  const section = sectionFor(sectionKey)!
  const router = useRouter()
  const [saved, setSaved] = useState(initial)
  const [values, setValues] = useState(initial)
  const [version, setVersion] = useState(startVersion)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const toast = useToast()
  const formRef = useRef<HTMLFormElement>(null)
  // Field mistakes stay at their fields; one summary toast counts them and moves focus to the first (§ Feedback 3).
  const [attempt, setAttempt] = useState(0)
  useErrorSummary(errors, { attempt, scope: formRef })
  const [pending, start] = useTransition()
  // The save's own answer wins over the page's until the page is loaded again.
  const [unratedNow, setUnratedNow] = useState<Unrated | null | undefined>(undefined)

  const dirty = JSON.stringify(values) !== JSON.stringify(saved)
  const changes = Object.keys(values).filter((k) => JSON.stringify(values[k]) !== JSON.stringify(saved[k])).length
  // The suggested PIN code, once added here: recorded with the save that keeps it (saveSection's `took`).
  const [took, setTook] = useState<string | null>(null)
  const root = useRef<HTMLDivElement>(null)
  // Ctrl/⌘+S presses the save bar's own button, as in the product editor (the one path a save takes).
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
  const preview: ShopFacts = useMemo(() => {
    const p = draftPatch(section, values) as Partial<ShopFacts> & { name?: string }
    return { ...facts, ...p, shopName: typeof p.name === 'string' && p.name ? p.name : facts.shopName }
  }, [section, values, facts])

  // What you sell has its own save: its unsaved tiles are the page's to guard too.
  const [sellDirty, setSellDirty] = useState(false)
  const guard = useLeaveGuard(dirty || sellDirty)

  const set = (k: string, v: string | boolean) => { setValues((x) => ({ ...x, [k]: v })); setErrors((e) => { const { [k]: _, ...rest } = e; return rest }) }

  function save() {
    start(async () => {
      const r = await saveSection(tenantId, section.key, values, version, took ?? undefined) // the page's store: a mismatch is refused
      if (r.ok) { setSaved(values); setVersion(r.version); setErrors({}); if (section.key === 'business') setUnratedNow(r.unrated ?? null); setTook(null); toast.ok(section.key === 'invoices' ? 'Saved. New slips and invoices use it. Invoices already issued keep theirs.' : 'Saved. Your store shows it now.'); settle(router); return }
      const fields = r.errors ?? {}
      setErrors(fields)
      if (Object.keys(fields).length) { setAttempt((a) => a + 1); return }
      // A conflict offers its one action: Reload (what is typed here is theirs to make again, the words say so). A save
      // from a tab opened before handover (PP1 screen 6) says nothing changed; Reload draws the page as it is now.
      const reload = { label: 'Reload', run: () => window.location.reload() }
      toast.error(r.error, r.locked ? { sub: OWNER_ONLY_WORDS.nothingChanged, action: reload } : r.conflict ? { action: reload } : undefined)
    })
  }

  const previewEl = section.preview === 'footer' ? <FooterPreview f={preview} />
    : section.preview === 'contact' ? <ContactPreview f={preview} />
    : section.preview === 'brand' ? <BrandPreview f={preview} />
    : section.key === 'payments' ? <CodPreview f={preview} />
    : section.preview === 'checkout' ? <CheckoutPreview f={preview} />
    : <InvoicePreview f={preview} fiscalYear={fiscalYear} />

  return (
    <div ref={root} className={STORE_FONT_VARS}>
      {head}
      {section.key === 'business' && <UnratedNotice u={unratedNow !== undefined ? unratedNow : unrated} />}
      <div className="mt-4 grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <form ref={formRef} className="space-y-4" noValidate onSubmit={(e) => { e.preventDefault(); if (dirty) save() }}>
          {section.key === 'store' && <ShopLogo tenantId={tenantId} current={facts.logoUrl ?? null} />}
          {section.key === 'invoices' && <DocLogo tenantId={tenantId} current={facts.docLogo} />}
          {section.blocks.some((b) => b.fields.some((f) => held.includes(f.key))) && (
            <Section title="Set in Delivery Zones" action={<Link href="/console/apps/delivery_zones" className={button({ variant: 'secondary' })}>Open Delivery Zones</Link>} />
          )}
          {section.blocks.map((b) => ({ b, all: b.fields.filter((f) => !held.includes(f.key)).filter((f) => !f.showIf || f.showIf.in.includes(String(values[f.showIf.key] ?? ''))) })).filter(({ all }) => all.length).map(({ b, all }) => {
            // PP1: what this person may not change reads as facts; a block locked whole carries the chip (and Ask the
            // owner) beside its title, unless the whole page is locked (the header says it once).
            const locked = !lock ? [] : lock.whole ? all : all.filter((f) => lock.fields.includes(f.key))
            const shown = all.filter((f) => !locked.includes(f))
            const blockLocked = !!lock && !lock.whole && !shown.length
            const title = <h2 className={section.blocks.length === 1 && b.title === section.title ? 'sr-only' : 'flex items-center text-section font-semibold'}>{b.title}{b.tip ? <InfoTip about={b.title.toLowerCase()}>{b.tip}</InfoTip> : null}</h2>
            // What you sell is its own card with its own save, as drawn (C1b·4): the page's save bar keeps its saved list.
            const packs = all.find((f) => f.kind === 'packs')
            if (packs) return sell ? (
              <Section key={b.title} flush labelledBy="sell-h">
                <SellField tiles={sell.tiles} saved={(saved[packs.key] as string[] | undefined) ?? []} inUse={sell.inUse} locked={locked.includes(packs)} version={version} onDirty={setSellDirty}
                  onSaved={(v, list) => { setVersion(v); setSaved((x) => ({ ...x, [packs.key]: list })); setValues((x) => ({ ...x, [packs.key]: list })) }} />
              </Section>
            ) : null
            return (
            <Section key={b.title}>
              {/* A page of one block named as the page: its name is the page's, said to a screen reader only (Settings board). */}
              {blockLocked ? (
                // As drawn: the title, the chip and Ask the owner in a row; on a phone the chip takes the line under them.
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 md:flex-nowrap">
                  {title}
                  <span className="order-3 w-full md:order-none md:w-auto"><Badge>{OWNER_ONLY_WORDS.chip}</Badge></span>
                  {ask ? <span className="ml-auto shrink-0"><AskOwner page={ask.page} asked={ask.asked} size="sm" /></span> : null}
                </div>
              ) : title}
              {b.hint && <p className="-mt-1 text-sm text-muted-foreground">{b.hint}</p>}
              {/* The drawn frame: switch rows, then the short fields side by side (three when there are three), then the wide
                  ones, each group under a hairline. */}
              {runs(shown).map((run, i) => (
                <div key={i} className={`${i ? 'border-t border-line-soft pt-4 ' : ''}${run.kind === 'grid' ? `grid gap-3 sm:grid-cols-2 ${run.fields.length >= 3 ? 'lg:grid-cols-3' : ''}` : 'flex flex-col gap-3'}`}>
                  {run.fields.map((f) => f.kind === 'pincode' ? <PincodeField key={f.key} f={f} value={values[f.key]} error={errors[f.key]} onChange={(v) => set(f.key, v)} saved={String(saved[f.key] ?? '')} savedPlace={place} /> : <FieldInput key={f.key} f={f} value={values[f.key]} error={errors[f.key]} onChange={(v) => set(f.key, v)}
                    locked={f.key === 'b2bInvoices' && values.turnoverBand !== undefined && values.turnoverBand !== 'under_5cr' ? 'Off at ₹5 crore and above until e-invoicing is set up.' : undefined}
                    after={f.key === 'codBlockedPincodes' && suggest && !String(values.codBlockedPincodes ?? '').split(/[\s,]+/).includes(suggest.pin) ? (
                      <p className="text-label text-muted-foreground">From your returns: <button type="button" className="text-link underline underline-offset-2"
                        onClick={() => { const list = String(values.codBlockedPincodes ?? '').split(/[\s,]+/).filter(Boolean); set('codBlockedPincodes', [...list, suggest.pin].join(', ')); setTook(suggest.pin); announce(`Added ${suggest.pin}`); document.getElementById('f-codBlockedPincodes')?.focus() }}>add {suggest.pin}</button> ({suggest.back} of {suggest.outcomes} came back)</p>
                    ) : null} />)}
                </div>
              ))}
              {locked.length > 0 && (
                <div className={shown.length ? 'border-t border-line-soft pt-4' : undefined}>
                  <LockedFacts fields={locked} values={values} chip={shown.length > 0} />
                </div>
              )}
            </Section>
            )
          })}
          <button type="submit" hidden />
        </form>
        <aside className="lg:sticky lg:top-16">
          {previewEl}
        </aside>
      </div>

      {dirty && <SaveBar placement="bottom" keys={mac ? '⌘S' : 'Ctrl+S'} count={changes} pending={pending} onSave={save} onDiscard={() => { setValues(saved); setErrors({}); setTook(null) }} />}
      <LeaveDialog open={!!guard.leaveTo} what={section.title} onStay={guard.stay} onLeave={() => guard.leave(() => setSaved(values))} />
    </div>
  )
}

type Run = { kind: 'rows' | 'grid'; fields: Field[] }
/** Consecutive fields of a kind together: switches and wide fields as rows, the rest as a grid. */
function runs(fields: Field[]): Run[] {
  const out: Run[] = []
  for (const f of fields) {
    const kind = f.kind === 'switch' || f.wide ? 'rows' : 'grid'
    const last = out.at(-1)
    if (last && last.kind === kind && !(kind === 'rows' && (f.kind === 'switch') !== (last.fields[0]?.kind === 'switch'))) last.fields.push(f)
    else out.push({ kind, fields: [f] })
  }
  return out
}
