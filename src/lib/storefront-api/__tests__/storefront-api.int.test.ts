// The Storefront API's door on a real Postgres (ADR-0018 § Gates and proof; V1 plan § SA0·5): a key names its own shop
// and nothing else, through the real definer and the real lookup; every stop answers the same 404; two keys never share
// a cached entry. Skipped unless INT_DB_HOST is set (the tenancy proof database: npm run verify:tenancy first).
// next/cache is a pass-through here (no Next server): the cached path's tags and purges are proved by
// scripts/verify/api-isr.mjs under `next start`.
import { describe, expect, it, vi } from 'vitest'
import { randomBytes, randomUUID } from 'node:crypto'
import { z } from 'zod'

vi.mock('next/cache', () => ({ unstable_cache: (fn: () => unknown) => fn, revalidateTag: () => {} }))

const host = process.env.INT_DB_HOST
const dbName = process.env.INT_DB_NAME ?? 'frata_proof'
const pass = process.env.INT_DB_PASSWORD ?? 'x'

describe.skipIf(!host)('the Storefront API door', () => {
  it('names the key’s own shop only, and every stop is one 404', async () => {
    process.env.DATABASE_URL = `postgresql://frata_app:${pass}@${host}/${dbName}`
    const { newKey, shownPrefix } = await import('@/domains/storefront-api/keys')
    const { keyHash } = await import('@/lib/queries/storefront-keys')
    const { apiRequest } = await import('../request')
    const postgres = (await import('postgres')).default
    const su = postgres(process.env.ADMIN_URL ?? `postgresql://postgres@${host}/${dbName}`, { max: 1, onnotice: () => {} })
    const rnd = (n: number) => new Uint8Array(randomBytes(n))
    const tag = String(Date.now() % 1_000_000)
    const shops = [randomUUID(), randomUUID()] as const
    const keys: Record<string, string> = {}
    try {
      for (const [i, t] of shops.entries()) {
        const apex = `int${tag}-${i}.in`
        const d = randomUUID()
        await su`insert into tenants (id, slug, name) values (${t}, ${`int${tag}-${i}`}, ${`Int ${i}`})`
        await su`insert into shop_settings (tenant_id, pickup_pincode) values (${t}, '452009')`
        await su`insert into shop_domains (id, tenant_id, host, apex, with_www, claimed_by, proved_at, cert_ok_at) values (${d}, ${t}, ${`checkout.${apex}`}, ${apex}, false, ${randomUUID()}, now(), now())`
        await su`update shop_settings set site_origin = ${`https://${apex}`}, site_domain_id = ${d} where tenant_id = ${t}`
        for (const [name, kind] of [['live', 'public'], ['gone', 'public'], ['test', 'test']] as const) {
          const k = newKey(kind, rnd)
          keys[`${i}:${name}`] = k
          await su`insert into storefront_keys (tenant_id, kind, name, hash, prefix, created_by, expires_at) values
            (${t}, ${kind}, ${name}, ${keyHash(k)}, ${shownPrefix(k)}, ${randomUUID()}, ${kind === 'test' ? new Date(Date.now() + 86_400_000) : null})`
        }
        await su`update storefront_keys set revoked_at = now(), revoked_by = ${randomUUID()} where tenant_id = ${t} and name = 'gone'`
      }
      const Out = z.strictObject({ shop: z.string() })
      const live = apiRequest({ version: '2026-12', tree: 'live', mode: 'isr', resource: 'probe', schema: Out, run: async (ctx) => ({ shop: ctx.tenantId }) })
      const test = apiRequest({ version: '2026-12', tree: 'test', mode: 'dynamic', resource: 'probe', schema: Out, run: async (ctx) => ({ shop: ctx.tenantId }) })
      const at = (key: string) => ({ params: Promise.resolve({ key }) })
      const r = (url = 'https://api.frrata.shop/2026-12/k/x/probe') => new Request(url)
      const read = async (h: typeof live, key: string) => { const res = await h(r(), at(key)); return { status: res.status, body: await res.text() } }

      expect(await read(live, keys['0:live']!)).toEqual({ status: 200, body: JSON.stringify({ shop: shops[0] }) })
      expect(await read(live, keys['1:live']!)).toEqual({ status: 200, body: JSON.stringify({ shop: shops[1] }) })
      expect(await read(test, keys['0:test']!)).toEqual({ status: 200, body: JSON.stringify({ shop: shops[0] }) })
      const notFound = { status: 404, body: '{"error":"not_found"}' }
      expect(await read(live, keys['0:gone']!)).toEqual(notFound)
      expect(await read(live, newKey('public', rnd))).toEqual(notFound)
      // The store opens: its test key stops; back to Frrata: everything stops.
      await su`update shop_settings set published_at = now() where tenant_id = ${shops[0]}`
      expect(await read(test, keys['0:test']!)).toEqual(notFound)
      expect(await read(test, keys['1:test']!)).toEqual({ status: 200, body: JSON.stringify({ shop: shops[1] }) })
      await su`update shop_settings set site_origin = null, site_domain_id = null where tenant_id = ${shops[1]}`
      expect(await read(live, keys['1:live']!)).toEqual(notFound)
      expect(await read(live, keys['0:live']!)).toEqual({ status: 200, body: JSON.stringify({ shop: shops[0] }) })
    } finally {
      await su`delete from storefront_keys where tenant_id in ${su(shops)}`
      await su`update shop_settings set site_origin = null, site_domain_id = null where tenant_id in ${su(shops)}`
      await su`delete from tenants where id in ${su(shops)}`
      await su.end()
    }
  })

  it('reads the catalogue of the key’s shop only: no other shop, no draft under a live key, no cost', async () => {
    process.env.DATABASE_URL = `postgresql://frata_app:${pass}@${host}/${dbName}`
    const { newKey, shownPrefix } = await import('@/domains/storefront-api/keys')
    const { keyHash } = await import('@/lib/queries/storefront-keys')
    const { apiRequest } = await import('../request')
    const { RESOURCES, pageParam, handleParam, handlePageParam, searchParam } = await import('../resources')
    const { SENTINELS } = await import('../../../../scripts/cost-sentinels.mjs')
    const postgres = (await import('postgres')).default
    const su = postgres(process.env.ADMIN_URL ?? `postgresql://postgres@${host}/${dbName}`, { max: 1, onnotice: () => {} })
    const rnd = (n: number) => new Uint8Array(randomBytes(n))
    const tag = String(Date.now() % 1_000_000)
    const shops = [randomUUID(), randomUUID()] as const
    const keys: string[] = [], tests: string[] = []
    try {
      for (const [i, t] of shops.entries()) {
        const apex = `cat${tag}-${i}.in`, d = randomUUID()
        await su`insert into tenants (id, slug, name) values (${t}, ${`cat${tag}-${i}`}, ${`Cat ${i}`})`
        await su`insert into shop_settings (tenant_id, pickup_pincode, legal_name) values (${t}, '452009', ${`Legal ${i}`})`
        await su`insert into shop_domains (id, tenant_id, host, apex, with_www, claimed_by, proved_at, cert_ok_at) values (${d}, ${t}, ${`checkout.${apex}`}, ${apex}, false, ${randomUUID()}, now(), now())`
        await su`update shop_settings set site_origin = ${`https://${apex}`}, site_domain_id = ${d} where tenant_id = ${t}`
        const [live, draft] = await su`insert into products ${su([
          { tenant_id: t, handle: `live-${i}`, title: `Live kurta ${i}`, status: 'active', published_at: new Date() },
          { tenant_id: t, handle: `draft-${i}`, title: `Draft kurta ${i}`, status: 'draft', published_at: null },
        ])} returning id`
        // Every cost a variant can carry is set: none may come out (ADR-0003).
        await su`insert into variants ${su([live!, draft!].map((p) => ({ tenant_id: t, product_id: p.id, price: 129900, stock: 5, unit_cost: 987654 })))}`
        // A collection holding both (only the listed one shows), and an old handle for the live product.
        const [c] = await su`insert into collections (tenant_id, handle, title, kind) values (${t}, ${`sarees-${i}`}, ${`Sarees ${i}`}, 'manual') returning id`
        await su`insert into collection_products ${su([live!, draft!].map((p, n) => ({ tenant_id: t, collection_id: c!.id, product_id: p.id, position: n })))}`
        await su`insert into product_handle_history (tenant_id, handle, product_id) values (${t}, ${`old-live-${i}`}, ${live!.id})`
        const k = newKey('public', rnd), tk = newKey('test', rnd)
        keys.push(k); tests.push(tk)
        await su`insert into storefront_keys (tenant_id, kind, name, hash, prefix, created_by, expires_at) values
          (${t}, 'public', 'Website', ${keyHash(k)}, ${shownPrefix(k)}, ${randomUUID()}, null),
          (${t}, 'test', 'Preview', ${keyHash(tk)}, ${shownPrefix(tk)}, ${randomUUID()}, ${new Date(Date.now() + 86_400_000)})`
      }
      const at = (key: string, more: Record<string, string> = {}) => ({ params: Promise.resolve({ key, ...more }) })
      const r = () => new Request('https://api.frrata.shop/2026-12/k/x/y')
      const live = (res: 'shop' | 'products' | 'product') => apiRequest({ version: '2026-12', tree: 'live', mode: 'isr', resource: res, schema: RESOURCES[res].schema,
        params: (res === 'products' ? pageParam : res === 'product' ? handleParam : undefined) as never, run: RESOURCES[res].run as never })
      const test = (res: 'products' | 'product') => apiRequest({ version: '2026-12', tree: 'test', mode: 'dynamic', resource: res, schema: RESOURCES[res].schema,
        params: (res === 'products' ? pageParam : handleParam) as never, run: RESOURCES[res].run as never })
      const read = async (p: Promise<Response>) => { const res = await p; return { status: res.status, body: await res.text() } }

      const page = await read(live('products')(r(), at(keys[0]!, { n: '1' })))
      expect(page.status).toBe(200)
      expect(JSON.parse(page.body).products.map((x: { handle: string }) => x.handle)).toEqual(['live-0'])
      const shop = await read(live('shop')(r(), at(keys[0]!)))
      expect(JSON.parse(shop.body)).toMatchObject({ legal: { legalName: 'Legal 0' }, siteOrigin: 'https://cat' + tag + '-0.in' })
      // B's product under A's key is "not found"; A's draft under A's live key too; under A's test key it reads.
      expect((await read(live('product')(r(), at(keys[0]!, { handle: 'live-1' })))).status).toBe(404)
      expect((await read(live('product')(r(), at(keys[0]!, { handle: 'draft-0' })))).status).toBe(404)
      expect((await read(test('product')(r(), at(tests[0]!, { handle: 'draft-0' })))).status).toBe(200)
      expect(JSON.parse((await read(test('products')(r(), at(tests[0]!, { n: '1' })))).body).products.map((x: { handle: string }) => x.handle)).toEqual(['live-0'])
      // The rest of the resources, on A's live key: B's collection is not found, A's lists only what is listed.
      const res = (name: 'collections' | 'collection' | 'offers' | 'search', more: Record<string, string> = {}, url?: string) => apiRequest({ version: '2026-12', tree: 'live',
        mode: name === 'search' ? 'dynamic' : 'isr', resource: name, schema: RESOURCES[name].schema, limit: name === 'search' ? 'search' : undefined,
        params: (name === 'collection' ? handlePageParam : name === 'search' ? searchParam : undefined) as never, run: RESOURCES[name].run as never })(new Request(url ?? 'https://api.frrata.shop/x'), at(keys[0]!, more))
      expect(JSON.parse(await (await res('collections')).text()).collections.map((c: { handle: string }) => c.handle)).toEqual(['sarees-0'])
      const col = JSON.parse(await (await res('collection', { handle: 'sarees-0', n: '1' })).text())
      expect(col.products.map((x: { handle: string }) => x.handle)).toEqual(['live-0'])
      expect((await res('collection', { handle: 'sarees-1', n: '1' })).status).toBe(404)
      expect(JSON.parse(await (await res('offers')).text())).toEqual({ bar: null })
      const found = JSON.parse(await (await res('search', {}, 'https://api.frrata.shop/x?q=kurta')).text())
      expect(found.products.map((x: { handle: string }) => x.handle)).toEqual(['live-0'])
      // A moved product answers with its current handle; another shop's old handle is not found.
      const moved = await read(live('product')(r(), at(keys[0]!, { handle: 'old-live-0' })))
      expect(moved.status).toBe(200)
      expect(JSON.parse(moved.body).handle).toBe('live-0')
      // G·4 through the real resources: the home collection, the JSON-LD on the Website's address (ruling C6), the
      // collection page's JSON-LD and the media origin's shape.
      const g4 = JSON.parse(moved.body) as { collection: { handle: string } | null; jsonLd: string }
      expect(g4.collection).toEqual({ handle: 'sarees-0', title: 'Sarees 0' })
      expect(JSON.parse(g4.jsonLd).url).toBe(`https://cat${tag}-0.in/products/live-0`)
      expect(g4.jsonLd).not.toContain('<')
      expect(JSON.parse(col.jsonLd)[0].itemListElement[1].item).toBe(`https://cat${tag}-0.in/collections/sarees-0`)
      expect(JSON.parse(shop.body).jsonLd).toContain(`https://cat${tag}-0.in`)
      expect('mediaOrigin' in JSON.parse(shop.body)).toBe(true)
      expect((await read(live('product')(r(), at(keys[0]!, { handle: 'old-live-1' })))).status).toBe(404)
      for (const body of [page.body, shop.body, (await read(live('product')(r(), at(keys[0]!, { handle: 'live-0' })))).body]) {
        expect(body).not.toContain('987654')
        for (const k of SENTINELS) expect(body).not.toContain(k)
      }
      // Content and pages (V1 SA1, on lane B's seam): A's own only; a draft page opens under no key until ADR-0018 § 12's signed preview token.
      for (const [i, t] of shops.entries()) await su.begin(async (tx) => {
        await tx`select set_config('app.tenant_id', ${t}, true)`
        await tx`insert into site_content (tenant_id, kind, key, value) values (${t}, 'contact', 'contact', ${tx.json({ line: `Call store ${i}` })})`
        const words = (h: string) => ({ story: { kind: 'text', body: [[{ text: `Story of ${h}` }]] } })
        await tx`insert into shop_pages (tenant_id, template, draft, live) values
          (${t}, 'about', ${tx.json({ title: `About ${i}`, handle: `about-${i}`, fill: words(`about-${i}`), hidden: false })}, ${tx.json({ title: `About ${i}`, handle: `about-${i}`, fill: words(`about-${i}`) })}),
          (${t}, 'about', ${tx.json({ title: `Soon ${i}`, handle: `soon-${i}`, fill: words(`soon-${i}`), hidden: false })}, null)`
      })
      const content = (tree: 'live' | 'test', name: 'content' | 'page' | 'faq', key: string, more: Record<string, string> = {}) => apiRequest({ version: '2026-12', tree,
        mode: tree === 'live' ? 'isr' : 'dynamic', resource: name, schema: RESOURCES[name].schema, params: (name === 'page' ? handleParam : undefined) as never,
        run: RESOURCES[name].run as never })(r(), at(key, more))
      const c0 = JSON.parse(await (await content('live', 'content', keys[0]!)).text())
      expect(c0).toMatchObject({ contact: 'Call store 0', pages: [{ handle: 'about-0', title: 'About 0', kind: 'about' }] })
      const p0 = await read(content('live', 'page', keys[0]!, { handle: 'about-0' }))
      expect(p0.status).toBe(200)
      expect(p0.body).toContain('Story of about-0')
      expect((await read(content('live', 'page', keys[0]!, { handle: 'about-1' }))).status).toBe(404)
      expect((await read(content('live', 'page', keys[0]!, { handle: 'soon-0' }))).status).toBe(404)
      expect((await read(content('test', 'page', tests[0]!, { handle: 'soon-0' }))).status).toBe(404)
      expect((await read(content('test', 'page', tests[0]!, { handle: 'about-0' }))).body).toContain('Story of about-0')
      expect((await read(content('test', 'page', tests[0]!, { handle: 'soon-1' }))).status).toBe(404)
      expect((await read(content('live', 'faq', keys[0]!))).status).toBe(404)
    } finally {
      await su`delete from shop_pages where tenant_id in ${su(shops)}`
      await su`delete from site_content where tenant_id in ${su(shops)}`
      await su`delete from storefront_keys where tenant_id in ${su(shops)}`
      await su`update shop_settings set site_origin = null, site_domain_id = null where tenant_id in ${su(shops)}`
      // The shops stay (price history holds them): the proof database is throwaway, and their keys are gone.
      await su.end()
    }
  })

  it('2027-01 answers policies from the key’s own store only; 2026-12 has no such resource (S5a·6)', async () => {
    process.env.DATABASE_URL = `postgresql://frata_app:${pass}@${host}/${dbName}`
    const { newKey, shownPrefix } = await import('@/domains/storefront-api/keys')
    const { keyHash } = await import('@/lib/queries/storefront-keys')
    const { apiRequest } = await import('../request')
    const { RESOURCES, RESOURCES_2027_01 } = await import('../resources')
    const { SENTINELS } = await import('../../../../scripts/cost-sentinels.mjs')
    const { existsSync } = await import('node:fs')
    const postgres = (await import('postgres')).default
    const su = postgres(process.env.ADMIN_URL ?? `postgresql://postgres@${host}/${dbName}`, { max: 1, onnotice: () => {} })
    const rnd = (n: number) => new Uint8Array(randomBytes(n))
    const tag = String(Date.now() % 1_000_000)
    const shops = [randomUUID(), randomUUID()] as const
    const keys: string[] = [], tests: string[] = []
    try {
      for (const [i, t] of shops.entries()) {
        const apex = `pol${tag}-${i}.in`, d = randomUUID()
        await su`insert into tenants (id, slug, name) values (${t}, ${`pol${tag}-${i}`}, ${`Pol ${i}`})`
        await su`insert into shop_settings (tenant_id, pickup_pincode, legal_name, return_kind, refund_days_min, refund_days_max, ship_cost_return)
          values (${t}, '452009', ${`Legal ${i}`}, 'refund_only', ${3 + i * 4}, ${5 + i * 5}, 98765)`
        await su`insert into shop_domains (id, tenant_id, host, apex, with_www, claimed_by, proved_at, cert_ok_at) values (${d}, ${t}, ${`checkout.${apex}`}, ${apex}, false, ${randomUUID()}, now(), now())`
        await su`update shop_settings set site_origin = ${`https://${apex}`}, site_domain_id = ${d} where tenant_id = ${t}`
        await su`insert into shop_policies (tenant_id, kind, body, updated_by) values (${t}, 'terms', ${`# Terms ${i}\n\nOnly store ${i}'s words.`}, ${randomUUID()})`
        const k = newKey('public', rnd), tk = newKey('test', rnd)
        keys.push(k); tests.push(tk)
        await su`insert into storefront_keys (tenant_id, kind, name, hash, prefix, created_by, expires_at) values
          (${t}, 'public', 'Website', ${keyHash(k)}, ${shownPrefix(k)}, ${randomUUID()}, null),
          (${t}, 'test', 'Preview', ${keyHash(tk)}, ${shownPrefix(tk)}, ${randomUUID()}, ${new Date(Date.now() + 86_400_000)})`
      }
      const at = (key: string) => ({ params: Promise.resolve({ key }) })
      const r = () => new Request('https://api.frrata.shop/2027-01/k/x/policies')
      const P = RESOURCES_2027_01.policies
      const live = apiRequest({ version: '2027-01', tree: 'live', mode: 'isr', resource: 'policies', schema: P.schema, run: P.run })
      const test = apiRequest({ version: '2027-01', tree: 'test', mode: 'dynamic', resource: 'policies', schema: P.schema, run: P.run })
      const read = async (p: Promise<Response>) => { const res = await p; return { status: res.status, body: await res.text(), version: res.headers.get('frrata-api-version') } }
      const terms = (body: string) => (JSON.parse(body) as { policies: { kind: string; words: string; updatedAt: string | null; sections: { heading: string | null; paragraphs: { text: string }[][] }[] }[] }).policies.find((p) => p.kind === 'terms')!

      for (const [i] of shops.entries()) {
        const a = await read(live(r(), at(keys[i]!)))
        expect(a.status).toBe(200)
        expect(a.version).toBe('2027-01')
        const t = terms(a.body)
        expect(t.words).toBe('own')
        expect(t.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)
        expect(t.sections).toEqual([{ heading: `Terms ${i}`, paragraphs: [[{ kind: 'text', text: `Only store ${i}'s words.` }]] }])
        // Each store's own refund promise, never another's; no cost leaves (ship_cost_return set on both rows).
        expect(JSON.parse(a.body).returns).toEqual({ kind: 'refund_only', days: 7, refundWorkingDays: { min: 3 + i * 4, max: 5 + i * 5 } })
        expect(a.body).not.toContain(`store ${1 - i}'s`)
        expect(a.body).not.toContain('98765')
        for (const s of SENTINELS) expect(a.body).not.toContain(s)
        expect((await read(test(r(), at(tests[i]!)))).body).toContain(`Only store ${i}'s words.`)
      }
      // A live key on the test tree, an unknown key: the one 404.
      expect(await read(test(r(), at(keys[0]!)))).toMatchObject({ status: 404, body: '{"error":"not_found"}' })
      expect(await read(live(r(), at(newKey('public', rnd))))).toMatchObject({ status: 404, body: '{"error":"not_found"}' })
      // 2026-12 names no policies resource and serves no such route (its path is no route: api-isr.mjs reads it under next start).
      expect('policies' in RESOURCES).toBe(false)
      for (const tree of ['k/[key]', 't/[key]', 'h']) expect(existsSync(`src/app/api/storefront/2026-12/${tree}/policies/route.ts`)).toBe(false)
    } finally {
      await su`delete from storefront_keys where tenant_id in ${su(shops)}`
      await su`delete from shop_policies where tenant_id in ${su(shops)}`
      await su`update shop_settings set site_origin = null, site_domain_id = null where tenant_id in ${su(shops)}`
      await su.end()
    }
  })
})
