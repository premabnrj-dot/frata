import 'server-only'
import { displayFamily } from '@/components/shop-preview/font-families'
import { resolveStored, schemeVars } from '@/domains/themes/resolve'
import { codeSource, type ManifestSource } from '@/domains/themes/source'
import type { Tx } from '@/lib/db'
import { extrasOffered } from '@/lib/queries/look'
import { previewLook, type StoredLook } from '@/lib/queries/shop-look'
import { manifestsFor } from '@/lib/themes/manifests'

// =============================================================================
// FILE: src/lib/theme-seam/look.ts — the seam's look reads (S7a·14, ADR-0014). The console's Settings and Content pages
// (and the product editor's extras) ask what a shop's look means for them in plain answers; none names a theme type.
// Read the LookRead BEFORE any transaction (never inside withTenant / asMember: P4), beside the page's other reads.
// S7b replaces this file's body (a shop's website is code then); its callers do not change.
// =============================================================================

declare const lookReadBrand: unique symbol
/** What a page read of the shop's look holds. Opaque: ask settingsLookOf or menuOptionsOf, never open it. */
export type LookRead = { readonly [lookReadBrand]: true }
type Held = { live: StoredLook | null; src: ManifestSource }
const held = (r: LookRead) => r as unknown as Held
const make = (h: Held) => h as unknown as LookRead

/** The shop whose accent and display font a look resolves against (a shop's settings, or its StoreShop). */
export type LookShop = { accent: string; displayFont: string }

/** The look and the manifests it resolves against: the two reads a page used to make by hand, in one slot of its
 *  Promise.all. `wanted` false skips the look (the page's section draws nothing from it) and keeps the manifests. */
export const lookReadFor = async (tenantId: string, wanted: boolean): Promise<LookRead> => {
  const [live, src] = await Promise.all([wanted ? previewLook(tenantId) : Promise.resolve(null), manifestsFor(tenantId)])
  return make({ live, src })
}

/** The read a page falls back to when its reads fail: no look (Classic) over the code's manifests. */
export const LOOK_READ_FALLBACK: LookRead = make({ live: null, src: codeSource })

/** The look's colours and display font for a Settings preview. */
export function settingsLookOf(read: LookRead, shop: LookShop): { vars: ReturnType<typeof schemeVars>; display: ReturnType<typeof displayFamily> } {
  const { live, src } = held(read)
  const theme = resolveStored(live, shop, src)
  return { vars: schemeVars(theme, 'paper'), display: displayFamily(theme.settings.pairing) }
}

/** What the Menus tab needs to explain itself: whether the look draws bottom tabs and a split header. */
export function menuOptionsOf(read: LookRead, shop: LookShop): { tabsOn: boolean; splitHeader: boolean } {
  const { live, src } = held(read)
  const theme = resolveStored(live, shop, src)
  return { tabsOn: theme.settings.bottomTabs, splitHeader: theme.settings.header === 'split' }
}

/** The manifests the product editor checks the look's extras against, read before its transaction (P4). */
export const extrasSourceFor = manifestsFor

/** Does the live or draft look offer product stories and "Pair it with"? Inside the caller's transaction. */
export const productExtrasOffered = (tx: Tx, tenantId: string, src: ManifestSource) => extrasOffered(tx, tenantId, src)
