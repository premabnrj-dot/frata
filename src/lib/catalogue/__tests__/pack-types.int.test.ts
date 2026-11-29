// What a store's change of "what you sell" does to its product types, on a real Postgres as frata_app (plan
// docs/plans/2026-11-23-c1-category-packs.md, C1b·3; tenancy review 2026-11-29): only the starting charts the new list has
// and the old one lacks, by name, once; nothing when the list is the same (a tagline save); nothing deleted or renamed;
// nothing for a store with no types yet (ensureTypes makes them at the first product). The HSN rule is packChange's,
// which the save folds into its update (pinned here against the stored row). Its own stores, rolled back. Skipped unless
// INT_DB_HOST is set.
import { randomUUID } from 'node:crypto'
import postgres from 'postgres'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const host = process.env.INT_DB_HOST
const dbName = process.env.INT_DB_NAME ?? 'frata_proof'
const pass = process.env.INT_DB_PASSWORD ?? 'x'

describe.skipIf(!host)('packTypesIn', () => {
  let su: ReturnType<typeof postgres>
  const T = randomUUID(), EMPTY = randomUUID()
  beforeAll(async () => {
    process.env.DATABASE_URL = `postgresql://frata_app:${pass}@${host}/${dbName}`
    su = postgres(process.env.INT_DB_SUPER_URL ?? `postgresql://postgres@${host}/${dbName}`, { max: 1, onnotice: () => {} })
    for (const id of [T, EMPTY]) {
      await su`insert into tenants (id, slug, name) values (${id}, ${'packs-' + id.slice(0, 8)}, 'Packs test')`
      await su`insert into shop_settings (tenant_id, support_email, home_state, sells, default_hsn) values (${id}, 'care@example.in', '29', ${['women']}, '6204')`
    }
  })
  afterAll(async () => {
    for (const id of [T, EMPTY]) { await su`delete from product_types where tenant_id = ${id}`; await su`delete from shop_settings where tenant_id = ${id}`; await su`delete from tenants where id = ${id}` }
    await su?.end()
  })

  const ROLLBACK = new Error('rollback')
  /** Runs `work` in the store's transaction and rolls it back. */
  async function inStore(id: string, work: (tx: import('@/lib/db').Tx, names: () => Promise<string[]>) => Promise<void>) {
    const { withTenant } = await import('@/lib/db/tenant')
    const { productTypes } = await import('@/lib/db/schema-catalogue')
    const { asc, eq } = await import('drizzle-orm')
    await withTenant(id, async (tx) => {
      const names = async () => (await tx.select({ n: productTypes.name }).from(productTypes).where(eq(productTypes.tenantId, id)).orderBy(asc(productTypes.name))).map((r) => r.n)
      await work(tx as unknown as import('@/lib/db').Tx, names)
      throw ROLLBACK
    }).catch((e) => { if (e !== ROLLBACK) throw e })
  }

  it('adds only the new starting charts, by name, once; a same-list save and a removal add or delete nothing', async () => {
    const { ensureTypes, packTypesIn } = await import('@/lib/catalogue/handles')
    await inStore(T, async (tx, names) => {
      await ensureTypes(tx, T)
      expect(await names()).toEqual(['Kurta set · Women', 'One size'])
      await packTypesIn(tx, T, ['women'], ['women', 'kids'])
      expect(await names()).toEqual(['Kids', 'Kurta set · Women', 'One size'])
      await packTypesIn(tx, T, ['women', 'kids'], ['women', 'kids'])
      await packTypesIn(tx, T, ['women'], ['women', 'kids'])
      expect(await names()).toEqual(['Kids', 'Kurta set · Women', 'One size'])
      await packTypesIn(tx, T, ['women', 'kids'], ['kids'])
      expect(await names()).toEqual(['Kids', 'Kurta set · Women', 'One size'])
    })
  })
  it('a store treated as clothing ([]) saving the same list adds nothing; beauty → none chosen adds the clothing charts', async () => {
    const { packTypesIn } = await import('@/lib/catalogue/handles')
    const { productTypes } = await import('@/lib/db/schema-catalogue')
    await inStore(T, async (tx, names) => {
      await tx.insert(productTypes).values({ tenantId: T, name: 'One size', sizeChart: { columns: [], rows: [], howToMeasure: '' } })
      await packTypesIn(tx, T, ['beauty'], ['beauty'])
      await packTypesIn(tx, T, [], [])
      expect(await names()).toEqual(['One size'])
      await packTypesIn(tx, T, ['beauty'], [])
      expect(await names()).toEqual(['Kurta set · Women', 'One size', 'Shirt · Men'])
    })
  })
  it('a store with no types yet gets none (the first product makes them)', async () => {
    const { packTypesIn } = await import('@/lib/catalogue/handles')
    await inStore(EMPTY, async (tx, names) => {
      await packTypesIn(tx, EMPTY, ['women'], ['women', 'kids', 'footwear'])
      expect(await names()).toEqual([])
    })
  })
  it('the starting HSN moves 6204 → 6211 on adding ethnic, and a merchant’s 6109 stays', async () => {
    const { packChange } = await import('@/domains/catalogue/packs')
    expect(packChange(['women'], ['women', 'ethnic'], '6204').hsn).toBe('6211')
    expect(packChange(['women'], ['women', 'ethnic'], '6109').hsn).toBeNull()
  })
})
