import 'server-only'
import { sql } from 'drizzle-orm'
import type { Tx } from '@/lib/db'

// =============================================================================
// FILE: src/lib/catalogue/shopper-print.ts — WHAT A SHOPPER CAN SEE OF ONE PRODUCT, AS TWO FINGERPRINTS (speed F24)
//
// A product save purged the whole catalogue every time, drafts included (signed-in F24: 17 catalogue purges across
// console writes; a merchant editing during a drop kept the shop uncached). A save now reads these before and after,
// inside its own transaction, and purges only what moved:
//   card — what the catalogue's entry holds for it (coreCatalogue, src/lib/queries/storefront.ts): handle, title,
//          status, schedule, options, category, tags; its sizes (price, stock, SKU…, never the cost); photos; colours;
//          details; collections. A change → the catalogue (every product entry carries that tag too).
//   page — everything else its own page reads: the product row whole (description, SEO, model, size chart's type,
//          label, stories, tax) and its pairs. A change with the same card → that product's own entry, by its handle.
// One statement; md5 only compares, it never leaves the server.
// =============================================================================

export type Prints = { card: string; page: string }

export async function shopperPrints(tx: Tx, tenantId: string, productId: string): Promise<Prints> {
  // `a` is one of the fixed aliases below; the ids go as parameters.
  const own = (a: 'v' | 'i' | 'c' | 'a' | 'cp' | 'pp') => sql`${sql.raw(a)}.tenant_id = ${tenantId} and ${sql.raw(a)}.product_id = ${productId}`
  const [r] = await tx.execute<{ card: string; page: string }>(sql`select
    md5(concat_ws('|',
      (select jsonb_build_array(p.handle, p.title, p.status, p.publish_at, p.options, p.taxonomy_category, p.tags)::text from products p where p.tenant_id = ${tenantId} and p.id = ${productId}),
      (select string_agg((to_jsonb(v) - 'unit_cost' - 'created_at')::text, ',' order by v.id) from variants v where ${own('v')}),
      (select string_agg((to_jsonb(i) - 'created_at')::text, ',' order by i.id) from product_images i where ${own('i')}),
      (select string_agg(to_jsonb(c)::text, ',' order by c.value) from product_colours c where ${own('c')}),
      (select string_agg(jsonb_build_array(a.attribute, a.values)::text, ',' order by a.attribute) from product_attributes a where ${own('a')}),
      (select string_agg(jsonb_build_array(cp.collection_id, cp.position)::text, ',' order by cp.collection_id) from collection_products cp where ${own('cp')})
    )) as card,
    md5(concat_ws('|',
      (select (to_jsonb(p) - 'version' - 'updated_at' - 'created_at')::text from products p where p.tenant_id = ${tenantId} and p.id = ${productId}),
      (select string_agg(jsonb_build_array(pp.paired_id, pp.position)::text, ',' order by pp.position) from product_pairs pp where ${own('pp')})
    )) as page`)
  return { card: r?.card ?? '', page: r?.page ?? '' }
}

/** What a save must purge: the catalogue when the card moved, the product's own entry when only its page did, else
 *  nothing (a draft: shoppers never see one). */
export const purgeFor = (live: boolean, before: Prints | null, after: Prints | null): 'catalogue' | 'product' | null =>
  !live || !before || !after ? null : before.card !== after.card ? 'catalogue' : before.page !== after.page ? 'product' : null
