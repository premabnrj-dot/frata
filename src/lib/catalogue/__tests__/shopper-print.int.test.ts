// What a product save purges (speed F24, src/lib/catalogue/shopper-print.ts) on a real Postgres, as frata_app: a change
// to what the catalogue's card shows (title, a price, stock, a photo's colour, a tag, a collection) moves the card; a
// change only its own page shows (description, SEO, a pair) moves the page alone; a cost or a save that changes nothing
// moves neither; a draft purges nothing. Skipped unless INT_DB_HOST is set; everything is rolled back.
import { describe, expect, it } from 'vitest'

const host = process.env.INT_DB_HOST
const dbName = process.env.INT_DB_NAME ?? 'frata_proof'
const pass = process.env.INT_DB_PASSWORD ?? 'x'
const A = '11111111-1111-1111-1111-111111111111'

describe.skipIf(!host)('shopper prints: what a product save purges', () => {
  it('card, page, neither; drafts nothing', async () => {
    process.env.DATABASE_URL = `postgresql://frata_app:${pass}@${host}/${dbName}`
    const { withTenant } = await import('@/lib/db/tenant')
    const { products, variants, productPairs } = await import('@/lib/db/schema-catalogue')
    const { shopperPrints, purgeFor } = await import('../shopper-print')
    const { and, eq } = await import('drizzle-orm')
    const ROLLBACK = new Error('rollback')
    await withTenant(A, async (tx) => {
      const [p] = await tx.insert(products).values({ tenantId: A, handle: `int-print-${Date.now()}`, title: 'Print kurta', options: ['Size'], optionValues: [['M']], status: 'active' }).returning({ id: products.id })
      const [o] = await tx.insert(products).values({ tenantId: A, handle: `int-print-o-${Date.now()}`, title: 'Other', status: 'active' }).returning({ id: products.id })
      const [v] = await tx.insert(variants).values({ tenantId: A, productId: p!.id, optionValues: ['M'], price: 100000, stock: 3, unitCost: 40000 }).returning({ id: variants.id })
      const id = p!.id
      const mine = and(eq(products.tenantId, A), eq(products.id, id))
      const after = async (change: () => Promise<unknown>) => { const b = await shopperPrints(tx, A, id); await change(); return purgeFor(true, b, await shopperPrints(tx, A, id)) }
      // Nothing changed (a save of the same form): nothing.
      expect(await after(async () => tx.update(products).set({ version: 9, updatedAt: new Date() }).where(mine))).toBe(null)
      // A cost only: shoppers never see it.
      expect(await after(async () => tx.update(variants).set({ unitCost: 45000 }).where(eq(variants.id, v!.id)))).toBe(null)
      // Its own page only: the product's entry.
      expect(await after(async () => tx.update(products).set({ description: 'Hand block printed.' }).where(mine))).toBe('product')
      expect(await after(async () => tx.update(products).set({ seoTitle: 'A kurta' }).where(mine))).toBe('product')
      expect(await after(async () => tx.insert(productPairs).values({ tenantId: A, productId: id, pairedId: o!.id, position: 0 }))).toBe('product')
      // The card: the catalogue.
      expect(await after(async () => tx.update(products).set({ title: 'Print kurta, indigo' }).where(mine))).toBe('catalogue')
      expect(await after(async () => tx.update(variants).set({ price: 120000 }).where(eq(variants.id, v!.id)))).toBe('catalogue')
      expect(await after(async () => tx.update(variants).set({ stock: 0 }).where(eq(variants.id, v!.id)))).toBe('catalogue')
      expect(await after(async () => tx.update(products).set({ tags: ['festive'] }).where(mine))).toBe('catalogue')
      // A draft: whatever changed, nothing (shoppers see no draft).
      const b = await shopperPrints(tx, A, id)
      await tx.update(products).set({ title: 'Draft title' }).where(mine)
      expect(purgeFor(false, b, await shopperPrints(tx, A, id))).toBe(null)
      throw ROLLBACK
    }).catch((e) => { if (e !== ROLLBACK) throw e })
  })
})
