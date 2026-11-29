import 'server-only'
import { shopLook } from '@/lib/queries/shop-look'
import { manifestsFor } from '@/lib/themes/manifests'
import { shopTheme, themeOf } from '@/lib/themes/page-look'

// =============================================================================
// FILE: src/lib/theme-seam/colours.ts — the seam's colours (S7a·15, ADR-0014): what a shop's look means for an email, a
// document and a share card, as plain hexes. No caller names a theme type. S7b replaces this file's body; callers stay.
// =============================================================================

/** A look's tint scheme: the colours a share card and an icon wear. */
export type Tint = { bg: string; text: string; sub: string }

/** The shop a look resolves against (a shop's settings or its StoreShop). */
type ShopArg = Parameters<typeof themeOf>[0]

/** The accent an order email wears before paperAccent: the live look's paper accent. A look that cannot be read is
 *  Classic (the email still goes). Read beside the manifests, as the sender and the preview always did. */
export async function emailLookAccent(tenantId: string, shop: ShopArg): Promise<string> {
  const [look, src] = await Promise.all([shopLook(tenantId).catch(() => null), manifestsFor(tenantId)])
  return themeOf(shop, look, src).schemes.paper.accent
}

/** The paper accent and the tint of a shop's live look (documents, share cards); resolved once per request. */
export async function shopLookColours(shop: ShopArg): Promise<{ accent: string; tint: Tint }> {
  const { schemes } = await shopTheme(shop)
  return { accent: schemes.paper.accent, tint: { bg: schemes.tint.bg, text: schemes.tint.text, sub: schemes.tint.sub } }
}
