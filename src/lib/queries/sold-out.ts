import 'server-only'
import { and, eq, inArray, sql } from 'drizzle-orm'
import { after } from 'next/server'
import { heldSql, owedSql } from '@/lib/db/order-predicates'
import { products, variants } from '@/lib/db/schema-catalogue'
import { withTenant } from '@/lib/db/tenant'
import { refreshProduct, refreshSoldOut } from '@/lib/storefront/refresh'

// =============================================================================
// FILE: src/lib/queries/sold-out.ts — A SELL-OUT'S PURGE, NARROWED (speed 2·4; storefront speed audit M1).
// The touched products' own pages always; the catalogue when a variant has no piece left (or an offer is used up). The tags are shopCached's
// (src/lib/queries/storefront.ts); the once-per-30 s throttle and its trailer are refresh.ts's (refreshSoldOut).
// =============================================================================

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/**
 * What a sale touched: each variant's product, by its handle, and the pieces a shopper can still take of it now
 * (stock − held − owed: the rule the shop's pages and the Storefront API read). One read, after the order's commit, in
 * no transaction of the order's.
 */
async function soldOutScope(tenantId: string, variantIds: string[]): Promise<{ handle: string; free: number }[]> {
  const ids = [...new Set(variantIds)].filter((x) => UUID.test(x)).slice(0, 50)
  if (!ids.length) return []
  const now = new Date()
  return (await withTenant(tenantId, (tx) => tx.select({ handle: products.handle, free: sql<number>`${variants.stock} - ${heldSql(tenantId, now)} - ${owedSql(tenantId, now)}` })
    .from(variants).innerJoin(products, and(eq(products.id, variants.productId), eq(products.tenantId, tenantId)))
    .where(and(eq(variants.tenantId, tenantId), inArray(variants.id, ids)))))
    .map((r) => ({ handle: r.handle, free: Number(r.free) }))
}

/**
 * A shopper's order (or its payment) took the last pieces of variants, left them at "Only N left", or used an offer
 * up: purge what changed. Each touched product's own pages purge at once (its tag: the product page and its API copy,
 * whose sizes say "Only N left" or Sold out). The catalogue — every list, card, filter and the bar, rebuilt cold —
 * purges (refreshSoldOut: once per shop per 30 s, one trailer) when ANY touched variant has no piece left: the Storefront
 * API's size filter and in-stock counts read the catalogue (api-contract review of speed 2·4), so a size gone is a
 * catalogue change even while the product keeps others. Also when an offer is used up, or the scope can't be read.
 * A sale that leaves every touched variant with pieces purges the product only (cards show no count: cardTag; the
 * API card's "left" waits for the next catalogue purge or its hour, as any stock change short of a sell-out always has).
 */
export async function refreshSold(tenantId: string, variantIds: string[], o: { offer?: boolean } = {}): Promise<void> {
  let scope: { handle: string; free: number }[] | null = null
  try { scope = await soldOutScope(tenantId, variantIds) } catch (e) { console.error('[refreshSold] scope', e instanceof Error ? e.name : 'error') }
  for (const h of new Set((scope ?? []).map((v) => v.handle))) refreshProduct(tenantId, h)
  if (o.offer || scope === null || scope.some((v) => v.free <= 0)) await refreshSoldOut(tenantId)
}

/** refreshSold after the reply (the shopper never waits on the read or the purge); outside a request, at once. */
export function refreshSoldLater(tenantId: string, variantIds: string[], o: { offer?: boolean } = {}): void {
  const work = () => refreshSold(tenantId, variantIds, o).catch((e: unknown) => console.error('[refreshSold]', e instanceof Error ? e.name : 'error'))
  try { after(work) } catch { void work() }
}
