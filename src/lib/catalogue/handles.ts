import 'server-only'
import { and, eq, sql } from 'drizzle-orm'
import { presetsFor } from '@/domains/catalogue/starting-charts'
import { handleFor, RESERVED_HANDLES } from '@/domains/catalogue/variants'
import type { Tx } from '@/lib/db'
import { arrayParam } from '@/lib/db/sql-array'
import { shopSettings } from '@/lib/db/schema'
import { productHandleHistory, products, productTypes } from '@/lib/db/schema-catalogue'

// A product's address and its shop's starting size charts: the helpers Products' actions share (inside the caller's
// tenant transaction; every read names the tenant).

/** The shop's starting size charts, made the first time they are needed (from what it said it sells). */
export async function ensureTypes(tx: Tx, tenantId: string) {
  const existing = await tx.select({ id: productTypes.id }).from(productTypes).where(eq(productTypes.tenantId, tenantId)).limit(1)
  if (existing.length) return
  // FOR SHARE: a first product made while Settings changes what the store sells waits for that save, then reads its list
  // (tenancy review 2026-11-29), so the charts it adds aren't missed.
  const [s] = await tx.select({ sells: shopSettings.sells }).from(shopSettings).where(eq(shopSettings.tenantId, tenantId)).for('share')
  const presets = presetsFor(s?.sells ?? [])
  await tx.insert(productTypes).values(presets.map((p) => ({ tenantId, name: p.name, sizeChart: p.chart }))).onConflictDoNothing()
}

/**
 * What a change of "what you sell" (Settings › Store details, C1b·3) does to the store's product types: the starting
 * charts `after` has and `before` lacks, by name, in one insert that skips a name the store already has. Nothing when
 * the two lists hold the same keys (a tagline save: `presetsFor([])` is clothing's, so comparing charts alone would add
 * them), nothing for a store with no types yet (ensureTypes makes them at the first product), never a delete or a
 * rename: products keep their types and charts. Inside the save's transaction.
 */
export async function packTypesIn(tx: Tx, tenantId: string, before: readonly string[], after: readonly string[]) {
  const a = new Set(after), b = new Set(before)
  if (a.size === b.size && [...a].every((k) => b.has(k))) return
  const had = new Set(presetsFor(before).map((p) => p.name))
  const add = presetsFor(after).filter((p) => !had.has(p.name))
  if (!add.length) return
  const existing = await tx.select({ id: productTypes.id }).from(productTypes).where(eq(productTypes.tenantId, tenantId)).limit(1)
  if (!existing.length) return
  await tx.insert(productTypes).values(add.map((p) => ({ tenantId, name: p.name, sizeChart: p.chart }))).onConflictDoNothing()
}

/** A free handle: "linen-kurta-set", else "-2", "-3"… within this shop. */
export async function freeHandle(tx: Tx, tenantId: string, title: string): Promise<string> {
  return (await freeHandles(tx, tenantId, [handleFor(title) || 'product']))[0]!
}

/** Room left for a "-N" suffix inside the 100 characters a handle may have. */
const stemOf = (base: string) => base.slice(0, 94).replace(/-+$/, '')

/** What a handle or SKU is without its trailing digits: "kurta-12" → "kurta-", "kurta" → "kurta". */
export const undigit = (s: string) => s.replace(/[0-9]+$/, '')

/**
 * Handles this shop's products have or had whose form without trailing digits is one of `keys` (undigit of a base,
 * and a stem + "-" for its "-N" forms). A superset of the exact ones is harmless: each is a real taken handle. One
 * cheap rtrim per row, no regex: the 10× read stays under 10 ms (write.int.test.ts, SPEED=1).
 */
export const takenHandles = (tx: Tx, tenantId: string, keys: string[]) => {
  const of = (col: typeof products.handle | typeof productHandleHistory.handle) => sql`rtrim(${col}, '0123456789') = any(${arrayParam(keys, 'text')})`
  return tx.select({ handle: products.handle }).from(products).where(and(eq(products.tenantId, tenantId), of(products.handle)))
    .union(tx.select({ handle: productHandleHistory.handle }).from(productHandleHistory).where(and(eq(productHandleHistory.tenantId, tenantId), of(productHandleHistory.handle))))
}

/**
 * Free handles for many new products in ONE read (the import's chunks, plan 2026-11-12-product-import PI·0): each base
 * as it is, else "-2", "-3"…, never one another product has or had (old addresses stay reserved for the product that
 * had them: they redirect to it), never one of Frrata's own (RESERVED_HANDLES: a product called Photos gets
 * "photos-2"), never two alike in the batch. `bases` are handle-shaped (handleFor).
 */
export async function freeHandles(tx: Tx, tenantId: string, bases: string[]): Promise<string[]> {
  if (!bases.length) return []
  if (bases.some((b) => !/^[a-z0-9-]{1,100}$/.test(b))) throw new Error('freeHandles: not a handle')
  const taken = await takenHandles(tx, tenantId, [...new Set(bases.flatMap((b) => [undigit(b), `${stemOf(b)}-`]))])
  const used = new Set([...RESERVED_HANDLES, ...taken.map((t) => t.handle)])
  return bases.map((base) => {
    let h = base
    for (let n = 2; used.has(h); n++) h = `${stemOf(base)}-${n}`
    used.add(h)
    return h
  })
}

/** Is `handle` free for this product: not another product's, and not another product's old address. */
export async function handleFree(tx: Tx, tenantId: string, handle: string, productId: string) {
  const [a] = await tx.select({ id: products.id }).from(products).where(and(eq(products.tenantId, tenantId), eq(products.handle, handle), sql`${products.id} <> ${productId}`)).limit(1)
  if (a) return false
  const [b] = await tx.select({ id: productHandleHistory.productId }).from(productHandleHistory).where(and(eq(productHandleHistory.tenantId, tenantId), eq(productHandleHistory.handle, handle), sql`${productHandleHistory.productId} <> ${productId}`)).limit(1)
  return !b
}

