import 'server-only'
import { mainAddress } from '@/domains/addresses/names'
import { estimateOf, type ShipCosts } from '@/domains/settings/ship-costs'
import type { MemberRole } from '@/domains/tenancy/roles'
import { takesLivePayments, type PaymentStatus } from '@/lib/payments/keys'
import { shopHost } from '@/lib/public-env'
import { withTenant } from '@/lib/db/tenant'
import { liveNamesFor, mainDomainIn } from './addresses'
import { paymentStatusFor } from './payments'
import { policyOverrides, shipCostsSeenBy, shopWithSettings } from './settings'

// =============================================================================
// FILE: src/lib/queries/settings-overview.ts — WHAT SETTINGS' LIST READS (speed plan 1·7, impact review 2026-11-30).
//
// The shop's row is the page; every other read is optional and fails ALONE, as it did before 1·7: payments "Couldn't
// load", shipping costs "Couldn't load", the policies counted without rewrites, the address as the shop's frrata name,
// no live-name check. So each runs in its own transaction beside the shop's (reads inside one transaction take turns,
// frata-architecture § Speed: side by side they cost no more wall time), and each failure is caught and logged by name.
// =============================================================================

export type ShipSeen = { visible: boolean; costs: ShipCosts | null }
export type SettingsOverview = {
  shop: NonNullable<Awaited<ReturnType<typeof shopWithSettings>>>
  /** Undefined: the read failed (the row says "Couldn't load"). */
  pay: PaymentStatus | undefined
  overrides: Record<string, string>
  mainHost: string
  names: { name: string; added: boolean; razorpayOk: boolean }[]
  /** Null: this member does not set costs (no row). Undefined: the read failed ("Couldn't load"). */
  seen: ShipSeen | null | undefined
}

const failed = <T>(what: string, fallback: T) => (err: unknown) => { console.error('[settings]', what, err instanceof Error ? err.name : 'error'); return fallback }

/** Null when the shop's row is missing; throws only when the shop's own read fails (the page's error panel). */
export async function settingsOverview(tenantId: string, role: MemberRole, setsCosts: boolean): Promise<SettingsOverview | null> {
  const [shop, pay, overrides, domain, seen] = await Promise.all([
    shopWithSettings(tenantId),
    paymentStatusFor(tenantId).catch(failed('payments', undefined)),
    policyOverrides(tenantId).catch(failed('policies', {} as Record<string, string>)),
    withTenant(tenantId, (tx) => mainDomainIn(tx, tenantId)).catch(failed('address', undefined)),
    setsCosts ? shipCostsSeenBy(tenantId, role).catch(failed('ship costs', undefined)) : Promise.resolve(null),
  ])
  if (!shop) return null
  // D1·8: the live names only when the shop takes live payments (a stage after the payments read).
  const names = takesLivePayments(pay ?? null) ? await liveNamesFor(tenantId).catch(failed('names', [])) : []
  return { shop, pay, overrides, mainHost: mainAddress(shopHost(shop.slug), domain ?? null), names, seen }
}

/** The Shipping costs row as Settings shows it: null when this member has no such row; "Couldn't load" when it failed. */
export function shipRow(seen: ShipSeen | null | undefined, inr: (p: number) => string): { summary: string; needs: boolean } | null {
  if (seen === null || (seen && !seen.visible)) return null
  if (seen === undefined) return { summary: 'Couldn’t load', needs: false }
  const est = estimateOf(seen.costs)
  return est ? { summary: `Delivery ${inr(est.delivery)} · return ${inr(est.ret)} · courier’s pay on delivery fee ${inr(est.codFee)}`, needs: false } : { summary: 'Not confirmed', needs: true }
}
