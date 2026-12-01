'use server'

import { saveBrand } from '@/lib/content/save'
import { and, eq, getTableColumns, sql } from 'drizzle-orm'
import { revalidatePath } from 'next/cache'
import { rerender } from '@/lib/rerender'
import { parseSection, sectionFor, editorsOf, type Patch, type Values } from '@/domains/settings/sections'
import { parseFields } from '@/domains/settings/fields'
import { packChange } from '@/domains/catalogue/packs'
import { packTypesIn } from '@/lib/catalogue/handles'
import { ASK_PAGES, lockedFor, refusalFor } from '@/domains/settings/owner-only'
import { z } from 'zod'
import { POLICY_PAGES, type PolicyPage } from '@/domains/policies/render'
import { cleanOwnWords, ownProblem } from '@/domains/policies/own'
import { hostFor, refreshHosts, refreshShop } from '@/lib/queries/storefront'
import { asMember } from '@/lib/auth/as-member'
import { CAN_BUILD, CAN_MANAGE, CAN_SET_COSTS, requireMember } from '@/lib/auth/require-member'
import { changeShopAddress, placeForPincode } from '@/lib/db/platform'
import { addressFacts } from '@/lib/queries/addresses'
import { oldNames } from '@/domains/addresses/names'
import { checkAddress } from '@/app/start/actions'
import type { AddressCheck } from '@/domains/signup/steps'
import { auditEvents, shopPolicies, shopSettings, tenants } from '@/lib/db/schema'
import { PINCODE_SHAPE, slugProblem } from '@/domains/signup/slug'
import { parseShipCosts, type ShipCostsInput } from '@/domains/settings/ship-costs'
import { dayIN } from '@/lib/format-date'
import { askedTodayIn, costsVisibleIn, hasOwnerHeldIn } from '@/lib/queries/settings'
import { columnsIn, NeededWhenOpen, OwnerOnly, VersionConflict, type SaveResult } from './save-locks'
import { errName } from '@/lib/log'
import { docImage } from '@/lib/documents/images'
import { LIMITS, withinLimit } from '@/lib/db/rate-limit'
import { acceptedBase, DOC_LOGO_SHAPE, storeHost, urlFor } from '@/domains/media/sizes'
import { BLOB_STORE_ID } from '@/lib/env'
import { liveWithoutRateIn } from '@/lib/queries/catalogue'
import { chargesGst, type Scheme } from '@/domains/tax/gst'

// Each section says who may save it (`editors`: owners, admins and the store's partner for the shop's own
// settings); the shop's address stays CAN_MANAGE. Each save checks the
// section's values with the same definition the form drew (src/domains/settings/
// sections.ts), carries the version the page loaded (two tabs never overwrite
// each other silently), and leaves an Activity row with who changed what.

/**
 * What to log when a write fails: the database's code and reason only. drizzle's
 * own message carries the query's parameters — a merchant's GSTIN, phones,
 * a whole policy page — and logs are not the place for them (tenancy audit).
 */
const dbReason = errName

export type { SaveResult }

/** The parts a page saves alone, by section (C1b: "Save what you sell"), named here and never by the client. */
const SAVED_ALONE = { sells: { section: 'store', keys: ['sells'] } } as const
export type SavedAlone = keyof typeof SAVED_ALONE
class FieldErrors extends Error { constructor(readonly errors: Record<string, string>) { super('fields') } }
class StaleRest extends Error {}

/**
 * `took`: the PIN code Settings › Pay on delivery suggested and the merchant added (recorded so the suggestion is measured).
 * `only`: a part the page saves on its own button ("Save what you sell"): only its keys are read from `values`, merged
 * over the stored row (parseFields), so the rest of the page is never parsed from the request or written (security review
 * 2026-11-29 MED-2).
 * `store`: the store the page was drawn for (a whole form): refused when it is not the one this request acts in
 * (security review 2026-11-29 M3: a page kept by the browser can be another store's).
 */
export async function saveSection(store: string, sectionKey: string, values: Values, version: number, took?: string, only?: SavedAlone): Promise<SaveResult> {
  const section = sectionFor(sectionKey)
  if (!section || !Number.isInteger(version)) return { ok: false, error: 'This page is out of date. Reload it.' }
  const part = only === undefined ? null : Object.hasOwn(SAVED_ALONE, only) && SAVED_ALONE[only].section === section.key ? SAVED_ALONE[only].keys : undefined
  if (part === undefined || (part && Object.keys(values ?? {}).some((k) => !(part as readonly string[]).includes(k)))) return { ok: false, error: 'This page is out of date. Reload it.' }
  const parsed = part ? null : parseSection(section, values)
  if (parsed && !parsed.ok) return { ok: false, error: 'Fix the marked fields, then save.', errors: parsed.errors }
  // Only a PIN code this save really adds to the list counts as taken (checked against the row below, in the transaction).
  const blocked = (parsed?.patch as Record<string, unknown> | undefined)?.codBlockedPincodes
  const candidate = section.key === 'payments' && typeof took === 'string' && /^[1-9]\d{5}$/.test(took) && Array.isArray(blocked) && blocked.includes(took) ? took : null
  // The fields a support visit's audit row names: what is written (locked fields dropped below leave it).
  const detail = { fields: parsed ? Object.keys(parsed.patch) : [] as string[] }
  try {
    const r = await asMember(section.editors, { action: `settings.${section.key}`, detail, store }, async (tx, auth) => {
      const tenantId = auth.membership.tenantId
      let patch: Patch
      if (part) {
        // saveSetupFields' lock order: the store's row (FOR KEY SHARE, as hasOwnerHeldIn takes it), then its settings row.
        await tx.select({ id: tenants.id }).from(tenants).where(eq(tenants.id, tenantId)).for('key share')
        const [row] = await tx.select({ name: tenants.name, settings: getTableColumns(shopSettings) }).from(tenants)
          .innerJoin(shopSettings, eq(shopSettings.tenantId, tenants.id)).where(eq(tenants.id, tenantId)).for('update', { of: shopSettings })
        if (!row) throw new VersionConflict()
        const p = parseFields(section, part, values, { ...row.settings, name: row.name })
        // A field outside the part that its stored value no longer passes (stale): the rest of the page needs its own save.
        if (!p.ok) throw 'errors' in p ? new FieldErrors(p.errors) : new StaleRest()
        patch = p.patch
        detail.fields = Object.keys(patch)
      } else patch = parsed!.patch
      const { name, ...columns } = patch
      await columnsIn(tx, auth, section, patch, values, columns as Patch, detail)
      const [was] = candidate ? await tx.select({ blocked: shopSettings.codBlockedPincodes }).from(shopSettings).where(eq(shopSettings.tenantId, tenantId)).for('update') : []
      const suggested = candidate && was && !was.blocked.includes(candidate) ? candidate : null
      // C1b·3: what the store sells, read locked after columnsIn (which drops a locked one), so the store's row is held
      // before its settings row; the change is the stored list's, never the page's.
      const [sold] = section.key === 'store' && Array.isArray(columns.sells)
        ? await tx.select({ sells: shopSettings.sells, defaultHsn: shopSettings.defaultHsn }).from(shopSettings).where(eq(shopSettings.tenantId, tenantId)).for('update')
        : []
      const change = sold ? packChange(sold.sells, columns.sells as string[], sold.defaultHsn) : null
      const [row] = await tx.update(shopSettings)
        .set({
          ...(columns as Partial<typeof shopSettings.$inferInsert>),
          // The starting HSN follows only while it is still the old list's (a merchant's own code is never replaced).
          ...(change?.hsn ? { defaultHsn: sql`case when ${shopSettings.defaultHsn} = ${sold!.defaultHsn} then ${change.hsn} else ${shopSettings.defaultHsn} end` } : {}),
          version: sql`${shopSettings.version} + 1`, updatedAt: new Date(),
        })
        .where(and(eq(shopSettings.tenantId, tenantId), eq(shopSettings.version, version)))
        .returning({ version: shopSettings.version })
      if (!row) throw new VersionConflict()
      if (sold) await packTypesIn(tx, tenantId, sold.sells, columns.sells as string[])
      if (typeof name === 'string') await tx.update(tenants).set({ name }).where(eq(tenants.id, tenantId))
      if (!auth.membership.supportSessionId) {
        const packs = change && (change.added.length || change.removed.length) ? { sells: { added: change.added, removed: change.removed } } : {}
        const hsn = change?.hsn ? { hsn: { from: sold!.defaultHsn, to: change.hsn } } : {}
        await tx.insert(auditEvents).values({ tenantId, actorUserId: auth.userId, actorEmail: auth.email, actorKind: 'member', action: `settings.${section.key}`, detail: { fields: detail.fields, ...(suggested ? { suggestedPin: suggested } : {}), ...packs, ...hsn } })
      }
      // A GSTIN saved: every live product without a rate is now 'gone' at checkout (quote). Said in the reply, not refused.
      const registered = section.key === 'business' && chargesGst({ gstin: (columns.gstin as string | null) ?? null, scheme: columns.gstScheme as Scheme })
      return { version: row.version, unrated: registered ? await liveWithoutRateIn(tx, tenantId, new Date()) : undefined }
    })
    if (!r.ok) return { ok: false, error: r.error }
    // S5a·4 (speed review M1): every entry a settings page feeds carries shop:<t>:settings (the store's facts, the
    // checkout look, the API's shop); 'shop' purged the whole catalogue with it.
    refreshShop(r.tenantId, 'settings')
    rerender()
    return { ok: true, version: r.value.version, ...(r.value.unrated ? { unrated: r.value.unrated } : {}) }
  } catch (err) {
    if (err instanceof FieldErrors) return { ok: false, error: 'Fix the marked fields, then save.', errors: err.errors }
    if (err instanceof StaleRest) return { ok: false, error: 'Fix the field marked above, then save again. Nothing was changed.' }
    if (err instanceof NeededWhenOpen) return { ok: false, error: 'Fix the marked fields, then save.', errors: err.errors }
    if (err instanceof OwnerOnly) return { ok: false, locked: true, error: refusalFor(err.page) }
    if (err instanceof VersionConflict) return { ok: false, conflict: true, error: 'Someone saved this page while you were editing. Reload to see their changes, then make yours again.' }
    console.error('[saveSection]', section.key, dbReason(err))
    return { ok: false, error: 'We couldn’t save. Nothing was changed. Try again in a minute.' }
  }
}

const PolicyText = z.object({ kind: z.enum(POLICY_PAGES.map(([k]) => k) as [PolicyPage, ...PolicyPage[]]), body: z.string().max(20000).nullable() })
const PolicyTexts = z.array(PolicyText).min(1).max(POLICY_PAGES.length)
/** `page`: the page whose words a field refusal is about (the form opens it). */
export type PolicyTextResult = { ok: true } | { ok: false; error: string; locked?: true; field?: true; page?: PolicyPage }
const NO_PAGE = 'That page isn’t there. Reload and try again.'
class TooMany extends Error {}

/** One policy page in the owner's own words, or `null` to follow the settings again: savePolicyPages with one page. */
export async function savePolicyText(store: string, kind: string, body: string | null): Promise<PolicyTextResult> {
  return savePolicyPages(store, [{ kind, body }])
}

/**
 * The policy pages' own words, every changed page in ONE save (S5a·4; security review LOW 2: a refusal never follows
 * a part already written), each body or `null` to follow the settings again. The input parsed first (a body that is not
 * a string is refused in the field's words, never thrown; a page named twice is refused); each body kept as ownSections
 * reads it (NFC, hidden characters gone but ZWNJ and ZWJ, "<" kept as a character) and refused at the field over its
 * caps; then, inside the transaction, PP1's lock BEFORE the count (security review LOW 1: a caller the lock refuses
 * never spends the store's ten a minute), counted once a save per store, failing closed. Purges the store's settings
 * entry only (the catalogue stays warm). `store`: the store the page was drawn for (asMember refuses a mismatch).
 */
export async function savePolicyPages(store: string, input: unknown): Promise<PolicyTextResult> {
  try {
    const p = PolicyTexts.safeParse(input)
    if (!p.success) {
      const issue = p.error.issues[0]
      const at = Array.isArray(input) && typeof issue?.path[0] === 'number' ? (input[issue.path[0]] as { kind?: unknown } | undefined)?.kind : undefined
      const page = POLICY_PAGES.find(([k]) => k === at)?.[0]
      return issue?.path[1] === 'body' ? { ok: false, field: true, error: 'Too long. Keep it to 20,000 characters.', ...(page ? { page } : {}) }
        : { ok: false, error: NO_PAGE }
    }
    if (new Set(p.data.map((x) => x.kind)).size !== p.data.length) return { ok: false, error: NO_PAGE }
    const pages = p.data.map((x) => ({ kind: x.kind, text: x.body === null ? null : cleanOwnWords(x.body).trim() }))
    for (const x of pages) {
      const problem = x.text === null ? null : ownProblem(x.text)
      if (problem) return { ok: false, field: true, error: problem, page: x.kind }
    }
    const action = `policy.${pages.every((x) => x.text === null) ? 'reset' : 'edit'}`
    const who = await requireMember(CAN_BUILD)
    if (!who.ok) return { ok: false, error: who.message }
    const r = await asMember(CAN_BUILD, { action, target: pages.map((x) => x.kind).join(','), store }, async (tx, auth) => {
      const tenantId = auth.membership.tenantId
      // PP1: a policy page's own words are the Policies page's, owner-only once the store has an owner (edit and reset).
      if (lockedFor(auth.membership.role, await hasOwnerHeldIn(tx, tenantId), !!auth.membership.supportSessionId).pages.includes('policies')) throw new OwnerOnly('policies')
      // Each save purges the store's settings entry: ten a minute bounds the purges, counted only once the saver may save.
      if (!(await withinLimit(LIMITS.policySave, tenantId, new Date(), true))) throw new TooMany()
      for (const { kind: k, text } of pages) {
        if (text === null) await tx.delete(shopPolicies).where(and(eq(shopPolicies.tenantId, tenantId), eq(shopPolicies.kind, k)))
        else await tx.insert(shopPolicies).values({ tenantId, kind: k, body: text, updatedBy: auth.userId })
          .onConflictDoUpdate({ target: [shopPolicies.tenantId, shopPolicies.kind], set: { body: text, updatedAt: new Date(), updatedBy: auth.userId } })
        if (!auth.membership.supportSessionId) {
          await tx.insert(auditEvents).values({ tenantId, actorUserId: auth.userId, actorEmail: auth.email, actorKind: 'member', action: `policy.${text === null ? 'reset' : 'edit'}`, target: k })
        }
      }
    })
    if (!r.ok) return { ok: false, error: r.error }
    // Speed review M1: the policies, checkout's trust block and the API's shop entry all carry shop:<t>:settings.
    refreshShop(r.tenantId, 'settings')
    revalidatePath('/console/settings/policies')
    return { ok: true }
  } catch (err) {
    if (err instanceof OwnerOnly) return { ok: false, locked: true, error: refusalFor('policies') }
    if (err instanceof TooMany) return { ok: false, error: 'Too many saves. Try again in a minute. Nothing was changed.' }
    console.error('[savePolicyPages]', dbReason(err))
    return { ok: false, error: 'We couldn’t save the page. Nothing was changed.' }
  }
}

const AskInput = z.enum(ASK_PAGES)

/**
 * Ask the owner (PP1): a partner on a store that has an owner tells its owners and Managers in Notices which locked page
 * to update. Takes the page only; who asks is the session's, the store the membership's. The definer (app_ask_owner,
 * drizzle/0150) is the lock: a live partner of this store, a store with an owner, at most one line a page an India day.
 * Never a support visit. Counted per person first, failing closed.
 */
export async function askOwnerAction(page: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  const parsed = AskInput.safeParse(page)
  if (!parsed.success) return { ok: false, error: 'Unknown page.' }
  const me = await requireMember(CAN_BUILD)
  if (!me.ok) return { ok: false, error: me.message }
  if (me.membership.supportSessionId) return { ok: false, error: 'A support visit can’t ask the owner.' }
  if (!(await withinLimit(LIMITS.askOwner, `${me.membership.tenantId}:${me.userId}`, new Date(), true))) return { ok: false, error: 'Too many asks this hour. Try again in an hour.' }
  try {
    const r = await asMember(CAN_BUILD, { action: 'settings.ask_owner', target: parsed.data }, async (tx, auth) => {
      const [row] = await tx.execute<{ asked: boolean }>(sql`select app_ask_owner(${auth.userId}::uuid, ${parsed.data}) as asked`)
      // Not written: already asked today (by anyone) is the same answer as a new line; anything else is a refusal.
      return row?.asked === true || (await askedTodayIn(tx, auth.membership.tenantId, parsed.data, new Date()))
    })
    if (!r.ok) return { ok: false, error: r.error }
    if (!r.value) return { ok: false, error: 'We couldn’t ask the owner. Nothing was sent.' }
    revalidatePath(`/console/settings/${parsed.data}`)
    return { ok: true }
  } catch (err) {
    console.error('[askOwnerAction]', errName(err))
    return { ok: false, error: 'We couldn’t ask the owner. Nothing was sent. Try again in a minute.' }
  }
}

const ADDRESS_ERRORS: Record<string, string> = {
  not_owner: 'Only the owner or a manager of this store can change its address.',
  frozen: 'Frrata has paused address changes for this store.',
  no_renames_left: 'No changes left.',
  needs_razorpay: 'Razorpay must approve this address first.',
  bad_slug: 'Letters, numbers and hyphens, at least 3.',
  slug_taken: 'That address is taken. Try another.',
}

/** The address check on Settings: like sign-up's, but one of this shop's own old names is free to take back. */
export async function checkShopAddress(slug: string): Promise<AddressCheck> {
  const auth = await requireMember(CAN_MANAGE)
  if (!auth.ok) return { state: 'shape' }
  const s = String(slug ?? '').toLowerCase()
  const f = await addressFacts(auth.membership.tenantId).catch(() => null)
  if (f && oldNames(f.names).includes(s)) return { state: 'ok' }
  return checkAddress(s)
}

export async function changeAddress(slug: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const auth = await requireMember(CAN_MANAGE)
  if (!auth.ok) return { ok: false, error: auth.message }
  if (auth.membership.supportSessionId) return { ok: false, error: 'Only the store’s owner can change its address.' }
  const s = String(slug ?? '').toLowerCase()
  const problem = slugProblem(s)
  if (problem) return { ok: false, error: problem === 'reserved' ? 'That address is reserved. Try another.' : ADDRESS_ERRORS.bad_slug! }
  const before = await addressFacts(auth.membership.tenantId).catch(() => null)
  const r = await changeShopAddress(auth.membership.tenantId, auth.userId, s)
  if (!r.ok) return { ok: false, error: ADDRESS_ERRORS[r.error] ?? 'We couldn’t change the address. Nothing was changed.' }
  // Every name the shop has had now leads to the new one: each host's lookup, and every page of the one it left
  // (storefront review 2026-11-07; shop addresses D·1, tenancy H5).
  const all = [...new Set([s, ...(before ? [before.slug, ...before.names.map((n) => n.name)] : [])])]
  refreshHosts(...all.map((n) => hostFor(n)))
  refreshShop(auth.membership.tenantId, 'shop')
  if (before) revalidatePath(`/s/${hostFor(before.slug)}`, 'layout')
  rerender()
  return { ok: true }
}

// ── Ship S·0: what shipping costs when the shop sends orders another way (owner call S3) ──

/**
 * Confirm the three shipping costs: saving them IS confirming them (profit then reads "estimated", not "before
 * shipping costs"). A merchant's cost: owners and admins, and a partner before handover (seesCosts; owner 2026-11-08).
 */
export async function saveShipCosts(store: string, input: ShipCostsInput): Promise<{ ok: true; confirmedOn: string } | { ok: false; error: string; errors?: Record<string, string> }> {
  const p = parseShipCosts(input)
  if (!p.ok) return { ok: false, error: 'Fix the marked fields, then save.', errors: p.errors as Record<string, string> }
  const v = p.paise
  try {
    // Owners, admins, and a partner before handover (CAN_SET_COSTS, then seesCosts in the same transaction).
    const r = await asMember(CAN_SET_COSTS, { action: 'settings.ship_costs', detail: { fields: ['shipCostDelivery', 'shipCostReturn', 'shipCostCod'] }, store }, async (tx, auth) => {
      if (!(await costsVisibleIn(tx, auth.membership.tenantId, auth.membership.role))) return 'handed_over' as const
      const now = new Date()
      const saved = await tx.update(shopSettings).set({ shipCostDelivery: v.delivery, shipCostReturn: v.ret, shipCostCod: v.cod, shipCostsConfirmedAt: now, updatedAt: now })
        .where(eq(shopSettings.tenantId, auth.membership.tenantId)).returning({ id: shopSettings.tenantId })
      return saved.length > 0
    })
    if (!r.ok) return { ok: false, error: r.error }
    if (r.value === 'handed_over') return { ok: false, error: 'The store’s owner sets its shipping costs now.' }
    if (!r.value) return { ok: false, error: 'We couldn’t save. Nothing was changed. Try again in a minute.' }
    rerender()
    // The date as the page says it, so the form shows it at once (not only after the refresh).
    return { ok: true, confirmedOn: dayIN(new Date()) }
  } catch (err) {
    console.error('[saveShipCosts]', dbReason(err))
    return { ok: false, error: 'We couldn’t save. Nothing was changed. Try again in a minute.' }
  }
}

/**
 * The logo for paper (Settings › Invoices and slips, D2): a PNG the browser uploaded to this shop's documents folder, or null
 * to go back to the shop's initial. Accepted only as this shop's exact path, and only once its bytes are a PNG within
 * the size limits (docImage reads it the way a document will). Never by a Frrata support visit.
 */
export async function setDocLogo(store: string, url: string | null): Promise<{ ok: true } | { ok: false; error: string }> {
  const editors = editorsOf('invoices')
  const me = await requireMember(editors)
  if (!me.ok) return { ok: false, error: me.message }
  if (me.membership.supportSessionId) return { ok: false, error: 'A support visit cannot change the store’s logo.' }
  if (!(await withinLimit(LIMITS.uploadShop, me.membership.tenantId, new Date(), true))) return { ok: false, error: 'Too many changes in the last few minutes. Try again shortly.' }
  // The owner's own upload only (documents/<uuid>.png): a brand's rendition is derived, never set here (one-address P1·4).
  if (url !== null && (typeof url !== 'string' || !DOC_LOGO_SHAPE.test(url.replace(/^https:\/\/[^/]+\//, '')) || !(await docImage(url, me.membership.tenantId)))) {
    return { ok: false, error: 'We couldn’t use that logo. Choose a PNG, JPEG or WebP image.' }
  }
  try {
    const r = await asMember(editors, { action: 'settings.documents.logo', detail: { set: url !== null }, store }, async (tx, auth) => {
      await tx.update(shopSettings).set({ docLogo: url, updatedAt: new Date() }).where(eq(shopSettings.tenantId, auth.membership.tenantId))
      await tx.insert(auditEvents).values({ tenantId: auth.membership.tenantId, actorUserId: auth.userId, actorEmail: auth.email, actorKind: 'member', action: 'settings.documents.logo', detail: { set: url !== null } })
    })
    if (!r.ok) return { ok: false, error: r.error }
    revalidatePath('/console/settings', 'layout')
    return { ok: true }
  } catch (err) {
    console.error('[setDocLogo]', dbReason(err))
    return { ok: false, error: 'We couldn’t save the logo. Nothing was changed. Try again in a minute.' }
  }
}

/**
 * The shop's logo (search and sharing S1·6): shown in the shop's header, its icon and its markup. Accepted only as this
 * shop's own brand photo (`acceptedBase`, the exact stored shape) whose bytes are WebP or JPEG; null goes back to the name.
 * Never by a Frrata support visit.
 */
export async function setShopLogo(store: string, base: string | null): Promise<{ ok: true; waits: boolean } | { ok: false; error: string }> {
  // One-address P1·3: the brand record's one writer (src/lib/content/save.ts) saves the logo too, the store's own folder
  // and its bytes checked there; a code-site store's partner on an open store waits for the owner as on Brand.
  const me = await requireMember(editorsOf('store'))
  if (!me.ok) return { ok: false, error: me.message }
  if (me.membership.supportSessionId) return { ok: false, error: 'A support visit cannot change the store’s logo.' }
  let url: string | null = null
  if (base !== null) {
    const host = storeHost(BLOB_STORE_ID)
    const accepted = host && typeof base === 'string' ? acceptedBase(base, host, me.membership.tenantId, 'brand') : null
    if (!accepted) return { ok: false, error: 'That logo could not be used. Choose a PNG, JPEG or WebP image.' }
    url = urlFor(accepted, 400)
  }
  // saveBrand counts the save, checks the file and purges; a partner's change on an open code-site store waits.
  const r = await saveBrand({ patch: { logos: { main: url } } }, 'settings.brand.logo', store)
  if (!r.ok) return { ok: false, error: r.fields?.main ? 'That logo could not be used. Choose a PNG, JPEG or WebP image.' : r.error }
  revalidatePath('/console/settings', 'layout')
  return { ok: true, waits: r.outcome === 'waits' }
}

/** Settings › Store's Pickup PIN code: its city and state from India Post's directory (the same for every store), or
 *  null when unknown. Moved here from sign-up (O1·5): only a person who may edit the store asks. */
export async function placeFor(pin: string): Promise<{ city: string; state: string } | null> {
  const auth = await requireMember(CAN_BUILD)
  if (!auth.ok || typeof pin !== 'string' || !PINCODE_SHAPE.test(pin)) return null
  return placeForPincode(pin).catch((err) => { console.error('[placeFor]', errName(err)); return null })
}
