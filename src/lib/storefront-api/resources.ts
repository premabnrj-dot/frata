import 'server-only'
import { apiBrand, previewBrand } from '@/lib/queries/brand'
import { rasterLogoMade } from '@/lib/media/brand-files'
import * as S from '@/domains/storefront-api/2026-12/schemas'
import * as S2701 from '@/domains/storefront-api/2027-01/schemas'
import { policiesIn, policiesOut } from '@/domains/storefront-api/2027-01/policies-map'
import { collectionOut, collectionPageOut, fromOurStore, MAX_PAGE, offersOut, pageOut, productOut, searchOut, shopOut } from '@/domains/storefront-api/2026-12/map'
import { apiAnnouncement, apiCatalogue, apiProduct, apiShop, draftCatalogue, previewProduct, shopAnnouncement, shopSettingsFor, type Lookup } from '@/lib/queries/storefront'
import { BadParam, type ApiCtx } from './request'
import { facetsOut, filterPageOut, parseFilter, type FilterQuery } from '@/domains/storefront-api/2026-12/filter'
import { visibility, type Status } from '@/domains/catalogue/availability'
import { storeHost } from '@/domains/media/sizes'
import { BLOB_STORE_ID } from '@/lib/env'
import { contentOut, faqOut, storePageOut } from '@/domains/storefront-api/2026-12/content-map'
import { collectionLd, homeCollection, productLd, shopLd, type LdShop } from '@/domains/storefront-api/2026-12/structured'
import { websiteOrigin } from '@/domains/storefront-api/origin'
import { collectionCovers } from '@/domains/storefront/sources'
import { apiCollections } from '@/lib/queries/storefront-collections'
import { resolvePage } from '@/domains/pages/page'
import { HANDLE as PAGE_HANDLE } from '@/domains/pages/templates'
import { apiContent, previewContent } from '@/lib/queries/content'
import { previewPages, shopPages, type ShopPage } from '@/lib/queries/pages'
import { previewEntry } from '@/domains/storefront-api/preview'
import { formatInr } from '@/lib/format'
import { paise } from '@/domains/money/paise'

// =============================================================================
// FILE: src/lib/storefront-api/resources.ts — VERSION 2026-12's RESOURCES (spec § 3; V1 plan § SA1·3).
//
// One function per resource, shared by the cached tree (live keys: the shop's cached loaders) and the dynamic tree (test
// keys: the uncached preview loaders: a draft product opens by its handle, never a draft page or FAQ; lists, collections and search stay listed-only; the
// offer bar is the shop's own live one under either key: a draft offer never shows). Every read takes the shop from ctx.tenantId, never anything
// else, and never opens a withTenant around a cached loader (P4). The answer is a mapper's output; apiRequest parses it.
// =============================================================================

// A build key (G·2, the header tree) reads what a test key reads, drafts included: its catalogue from the one raw draft
// entry per store (15 s, purged by every catalogue save), its pages and FAQ as they stand now (drafts and hidden ones).
// A Test key reads the same entry (security review 2026-11-22 MED-2): it is in browsers and request logs by design, so
// its 300 reads a minute must not each be a 200–370 ms uncached catalogue read.
const loaders = (ctx: ApiCtx) => ctx.keyKind === 'public'
  ? { shop: apiShop, catalogue: apiCatalogue, product: apiProduct, content: apiContent, brand: apiBrand }
  // The shop's settings have no drafts: the 60 s entry every settings save purges (speed review MED-3), not ~16 statements.
  : { shop: shopSettingsFor, catalogue: draftCatalogue, product: previewProduct, content: previewContent, brand: previewBrand }
/** The store's pages for this key: a build key's include drafts and hidden ones (the build-key amendment, point 4). */
const pagesFor = (ctx: ApiCtx) => (ctx.keyKind === 'build' ? previewPages(ctx.tenantId) : shopPages(ctx.tenantId))

/** One page by its address: a live page only, under either key. A draft page or FAQ needs ADR-0018 § 12's signed
 *  preview token (tenant, key id, entry, ≤ 10 minutes), which SA1b builds; until then a test key reads what is live
 *  (owner, 2026-11-15: ship with drafts closed to test keys). */
async function pageAt(ctx: ApiCtx, handle: string): Promise<Pick<ShopPage, 'handle' | 'title' | 'template' | 'fill'> | null> {
  if (!PAGE_HANDLE.test(handle)) return null
  return (await pagesFor(ctx)).find((p) => p.handle === handle) ?? null
}
/** A page as the store shows a shopper (never a sample or an example), bound answers from the store's Settings. */
async function pageNodes(ctx: ApiCtx, p: Pick<ShopPage, 'template' | 'fill'>) {
  const s = await loaders(ctx).shop(ctx.tenantId)
  return s ? resolvePage(p.template, p.fill, 'shop', { facts: s, overrides: s.overrides, inr: (n) => formatInr(paise(n)) }) : null
}

/** G15: what the structured data reads of the shop entry, by name (never the entry spread), and the website's origin. */
type ShopEntry = NonNullable<Awaited<ReturnType<typeof apiShop>>>
const ldShop = (s: ShopEntry, logo: string | null): LdShop => ({ shopName: s.shopName, logo, instagram: s.instagram, codOn: s.codOn, returnDays: s.returnDays,
  returnKind: s.returnKind, shippingFlat: s.shippingFlat, freeShippingAbove: s.freeShippingAbove, metroDays: s.metroDays, restDays: s.restDays,
  dispatchDays: s.dispatchDays, zones: s.zones ?? null })
const originOf = (s: ShopEntry) => websiteOrigin(s.siteOrigin, `https://${s.host}`)

/** The mappers' context: the shop from the key, and Frrata's one media store (photos from anywhere else are dropped). */
const mapCtx = (ctx: ApiCtx) => ({ tenantId: ctx.tenantId, mediaHost: storeHost(BLOB_STORE_ID) })

const HANDLE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
/** A page number 1–MAX_PAGE from the path, or null (a 404 before any read). */
export const pageParam = (raw: Record<string, string | string[] | undefined>) => {
  const n = typeof raw.n === 'string' && /^[1-9]\d?$/.test(raw.n) ? Number(raw.n) : null
  return n === null || n > MAX_PAGE ? null : { page: n }
}
export const handleParam = (raw: Record<string, string | string[] | undefined>) =>
  typeof raw.handle === 'string' && raw.handle.length <= 100 && HANDLE.test(raw.handle) ? { handle: raw.handle } : null
export const handlePageParam = (raw: Record<string, string | string[] | undefined>) => {
  const h = handleParam(raw), p = pageParam(raw)
  return h && p ? { ...h, ...p } : null
}
export const searchParam = (_raw: unknown, search: URLSearchParams | null) => {
  const q = (search?.get('q') ?? '').trim().replace(/\s+/g, ' ')
  return q.length >= 1 && q.length <= 60 ? { q } : null
}

/** A filtered page: its number from the path, its filter from the query (SA1b D·5); a grammar error is a 400. */
export const filterParam = (raw: Record<string, string | string[] | undefined>, search: URLSearchParams | null) => {
  const n = pageParam(raw)
  if (!n) return null
  const q = parseFilter(search)
  return 'bad' in q ? new BadParam(q.bad) : { ...n, filter: q }
}

export const RESOURCES_2026_12 = {
  shop: { schema: S.Shop, run: async (ctx: ApiCtx) => {
    // The site origin from the shop entry itself, read once, so this answer and the shop's move never disagree (SA1b).
    const [s, brand] = await Promise.all([loaders(ctx).shop(ctx.tenantId), loaders(ctx).brand(ctx.tenantId)])
    if (!s) return null
    const logoUrl = await rasterLogoMade(ctx.tenantId, s.logoUrl)
    // M7: shop.logo stays raster; an SVG main logo is answered there as its PNG rendition (brand.logos carries the SVG).
    const m = mapCtx(ctx)
    const logo = logoUrl && fromOurStore(m, logoUrl) ? logoUrl : null
    return shopOut(m, { ...s, logoUrl }, { site: s.siteOrigin, checkout: `https://${s.host}` }, ctx.now, brand, shopLd(ldShop(s, logo), originOf(s)))
  } },
  products: { schema: S.Page, run: async (ctx: ApiCtx, p: { page: number }) =>
    pageOut(mapCtx(ctx), (await loaders(ctx).catalogue(ctx.tenantId)).products, p.page, ctx.now) },
  product: { schema: S.Product, run: async (ctx: ApiCtx, p: { handle: string }) => {
    const read = loaders(ctx).product
    let found: Lookup = await read(ctx.tenantId, p.handle)
    // A moved product answers with its current handle (spec § 3, architecture 8): one more read, never a redirect.
    if (found.kind === 'moved' && HANDLE.test(found.to)) found = await read(ctx.tenantId, found.to)
    if (found.kind !== 'current') return null
    // Under a live key, only what the shop's own product page would open now (its rule, not a copy): no draft, and no
    // scheduled product before its moment (security of the drop; impact review 2026-11-15 BLOCKER).
    const got = found.product
    if (ctx.keyKind === 'public' && !visibility(got.status as Status, got.publishAt ? new Date(got.publishAt) : null, ctx.now).reachable) return null
    // G6 and G15 (contract review M10), only for a product that answers: the home collection reads the catalogue's
    // collections, the JSON-LD the shop's settings, so this copy carries their tags too (a Website move re-addresses it).
    // Live copies read the collections alone (speed review MED-2); test and build keys the shared draft entry.
    const [shop, colls] = await Promise.all([loaders(ctx).shop(ctx.tenantId),
      ctx.keyKind === 'public' ? apiCollections(ctx.tenantId) : loaders(ctx).catalogue(ctx.tenantId).then((c) => c.collections)])
    const m = mapCtx(ctx)
    return { ...productOut(m, got, ctx.now), collection: homeCollection(got, colls, ctx.now),
      ...(shop ? { jsonLd: productLd(m, got, ldShop(shop, shop.logoUrl && fromOurStore(m, shop.logoUrl) ? shop.logoUrl : null), originOf(shop), ctx.now) } : {}) }
  } },
  collections: { schema: S.Collections, run: async (ctx: ApiCtx) => {
    const cat = await loaders(ctx).catalogue(ctx.tenantId)
    const m = mapCtx(ctx)
    const list = cat.collections.slice(0, 500)
    const covers = collectionCovers(list, cat.products, ctx.now)
    return { collections: list.map((c) => collectionOut(c, { m, first: covers.get(c) ?? null })) }
  } },
  collection: { schema: S.CollectionPage, run: async (ctx: ApiCtx, p: { handle: string; page: number }) => {
    const [cat, shop] = await Promise.all([loaders(ctx).catalogue(ctx.tenantId), loaders(ctx).shop(ctx.tenantId)])
    const c = cat.collections.find((x) => x.handle === p.handle) ?? cat.collections.find((x) => x.handle === cat.movedCollections?.[p.handle])
    return c ? collectionPageOut(mapCtx(ctx), c, cat.products, p.page, ctx.now, shop ? collectionLd(c, cat.products, shop.shopName, originOf(shop), ctx.now) : undefined) : null
  } },
  offers: { schema: S.Offers, run: async (ctx: ApiCtx) => offersOut(await (ctx.keyKind === 'public' ? apiAnnouncement : shopAnnouncement)(ctx.tenantId), ctx.now) },
  content: { schema: S.Content, run: async (ctx: ApiCtx) => {
    const [c, pages] = await Promise.all([loaders(ctx).content(ctx.tenantId), pagesFor(ctx)])
    return contentOut(c, pages, ctx.now)
  } },
  page: { schema: S.StorePage, run: async (ctx: ApiCtx, p: { handle: string }) => {
    const page = await pageAt(ctx, p.handle)
    const nodes = page && await pageNodes(ctx, page)
    return page && nodes ? storePageOut(mapCtx(ctx), page, nodes) : null
  } },
  faq: { schema: S.Faq, run: async (ctx: ApiCtx) => {
    // The live FAQ under either key, as pages/{handle}: its draft waits for the signed preview token (ADR-0018 § 12).
    const page = (await pagesFor(ctx)).find((x) => x.template === 'faq')
    const nodes = page && await pageNodes(ctx, page)
    return page && nodes ? faqOut(page, nodes) : null
  } },
  // ADR-0018 § 12 (SA1b D·4): a page or the FAQ as it stands now, hidden or unpublished, under a token apiRequest has
  // already checked for this store, key and entry. Read after previewPages' own transaction (P4).
  previewPage: { schema: S.StorePage, entry: (p: { handle: string }) => previewEntry('page', p.handle), run: async (ctx: ApiCtx, p: { handle: string }) => {
    if (!PAGE_HANDLE.test(p.handle)) return null
    const page = (await previewPages(ctx.tenantId)).find((x) => x.handle === p.handle && x.template !== 'faq')
    const nodes = page && await pageNodes(ctx, page)
    return page && nodes ? storePageOut(mapCtx(ctx), page, nodes) : null
  } },
  previewFaq: { schema: S.Faq, entry: () => previewEntry('faq'), run: async (ctx: ApiCtx) => {
    const page = (await previewPages(ctx.tenantId)).find((x) => x.template === 'faq')
    const nodes = page && await pageNodes(ctx, page)
    return page && nodes ? faqOut(page, nodes) : null
  } },
  // D2 (SA1b D·5): the filter menu (a cached copy on the live tree) and a filtered page (dynamic, by its query). Listed
  // only under either key, like lists and search: a facet never counts a draft's sizes or colours.
  facets: { schema: S.Facets, run: async (ctx: ApiCtx) => facetsOut((await loaders(ctx).catalogue(ctx.tenantId)).products, ctx.now) },
  filter: { schema: S.FilterPage, run: async (ctx: ApiCtx, p: { page: number; filter: FilterQuery }) =>
    filterPageOut(mapCtx(ctx), await loaders(ctx).catalogue(ctx.tenantId), p.filter, p.page, ctx.now) },
  search: { schema: S.Search, run: async (ctx: ApiCtx, p: { q: string }) =>
    searchOut(mapCtx(ctx), (await loaders(ctx).catalogue(ctx.tenantId)).products, p.q, ctx.now) },
} as const

/** 2026-12's map by its first name (the int tests and older callers); a version's routes read its own dated map. */
export const RESOURCES = RESOURCES_2026_12

/**
 * VERSION 2027-01's RESOURCES (S5a·5–6): every resource 2026-12's map answers, the same, plus `policies`; its generated
 * routes read this map (scripts/api-version.mjs swaps RESOURCES_2026_12 for it), so a 2027-01-only field lands here.
 * `policies` reads the shop entry alone: on the live tree `apiShop` (the API's hour, tags shop:<t> and shop:<t>:settings, so a Settings save and an own-words
 * save, `refreshShop(t, 'settings')`, make it fresh while the catalogue's copies stay warm; a delivery-zone save purges
 * shop:<t>); on test and build keys the 60 s settings entry those saves purge too. The mapper gets the named pick.
 */
export const RESOURCES_2027_01 = {
  ...RESOURCES_2026_12,
  policies: { schema: S2701.Policies, run: async (ctx: ApiCtx) => {
    const s = await loaders(ctx).shop(ctx.tenantId)
    return s ? policiesOut(policiesIn(s), { checkout: `https://${s.host}` }, (n) => formatInr(paise(n))) : null
  } },
} as const
