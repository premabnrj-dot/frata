import 'server-only'
import { and, eq, sql } from 'drizzle-orm'
import { after } from 'next/server'
import { heldSql, owedSql } from '@/lib/db/order-predicates'
import { products, variants } from '@/lib/db/schema-catalogue'
import { withTenant } from '@/lib/db/tenant'
import { refreshProduct, refreshSoldOut } from '@/lib/storefront/refresh'

// =============================================================================
// FILE: src/lib/queries/sold-out.ts — A SELL-OUT'S PURGE, NARROWED (speed 2·4; storefront speed audit M1).
// The product's own pages always; the catalogue only when a card changed. The tags are shopCached's
// (src/lib/queries/storefront.ts); the once-per-30 s throttle and its trailer are refresh.ts's (refreshSoldOut).
// =============================================================================

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/**
 * What a sell-out touched: each product the sold-out variants belong to, by its handle, and whether it still has a piece
 * a shopper can take (stock − held − owed > 0 on any live variant: the card's own rule, cardTag, which shows nothing
 * while one is in stock). One read, after the order's commit, in no transaction of the order's.
 */
async function soldOutScope(tenantId: string, variantIds: string[]): Promise<{ handle: string; left: boolean }[]> {
  const ids = [...new Set(variantIds)].filter((x) => UUID.test(x)).slice(0, 50)
  if (!ids.length) return []
  const now = new Date()
  return withTenant(tenantId, (tx) => tx.select({ handle: products.handle, left: sql<boolean>`bool_or(${variants.stock} - ${heldSql(tenantId, now)} - ${owedSql(tenantId, now)} > 0)` })
    .from(variants).innerJoin(products, and(eq(products.id, variants.productId), eq(products.tenantId, tenantId)))
    .where(and(eq(variants.tenantId, tenantId), sql`${variants.archivedAt} is null`,
      sql`${variants.productId} in (select v.product_id from ${variants} v where v.tenant_id = ${tenantId} and v.id in ${ids})`))
    .groupBy(products.handle))
}

/**
 * A shopper's order (or its payment) sold variants out, or used an offer up: purge what changed and no more. Each
 * touched product's own pages purge at once (its tag: the product page and its API copy). The catalogue — every list,
 * card and the bar, rebuilt cold — purges (refreshSoldOut: once per shop per 30 s, one trailer) only when a product has
 * no piece left (its card now says Sold out, Pre-order or Made to order) or an offer is used up. A size gone while
 * others remain changes no card: the lists keep their cached copy. The scope not read: the catalogue, as before.
 */
export async function refreshSold(tenantId: string, variantIds: string[], o: { offer?: boolean } = {}): Promise<void> {
  let scope: { handle: string; left: boolean }[] | null = null
  try { scope = await soldOutScope(tenantId, variantIds) } catch (e) { console.error('[refreshSold] scope', e instanceof Error ? e.name : 'error') }
  for (const p of scope ?? []) refreshProduct(tenantId, p.handle)
  if (o.offer || scope === null || scope.some((p) => !p.left)) await refreshSoldOut(tenantId)
}

/** refreshSold after the reply (the shopper never waits on the read or the purge); outside a request, at once. */
export function refreshSoldLater(tenantId: string, variantIds: string[], o: { offer?: boolean } = {}): void {
  const work = () => refreshSold(tenantId, variantIds, o).catch((e: unknown) => console.error('[refreshSold]', e instanceof Error ? e.name : 'error'))
  try { after(work) } catch { void work() }
}
