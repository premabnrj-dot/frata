import 'server-only'
import { randomUUID } from 'node:crypto'
import { lookup as dnsLookup, type LookupAddress } from 'node:dns'
import { request } from 'node:https'
import sharp from 'sharp'
import { MAX_PHOTOS_PER_PRODUCT } from '@/domains/catalogue/import/photos'
import { cleanPhotoUrl, isPublicAddress, MAX_PHOTOS_FROM_LINKS } from '@/domains/import/photo-urls'
import { MAX_SOURCE_BYTES, storeHost, widthsFor } from '@/domains/media/sizes'
import type { Tx } from '@/lib/db'
import { withTenant } from '@/lib/db/tenant'
import { BLOB_STORE_ID, isBlobConfigured } from '@/lib/env'
import { errName } from '@/lib/log'
import { putFile } from '@/lib/media/brand-files'
import { enqueue, GiveUp, type OutboxRow } from '@/lib/outbox'
import { and, eq, gt, sql } from 'drizzle-orm'
import { outbox } from '@/lib/db/schema'
import { products } from '@/lib/db/schema-catalogue'
import { removePhotoFiles } from './photo-files'
import { attachIn, type NewPhoto } from './photos'

// =============================================================================
// FILE: src/lib/catalogue/photo-fetch.ts — A DRAFT'S PHOTOS FROM ITS OLD STORE'S LINKS (Bring your store SI·1 task 6; owner
// 2026-11-29). An import enqueues one outbox row per draft with links (`photo.fetch`, in the chunk's transaction); this
// sender fetches each link, makes the shop's ladder of WebP sizes with sharp, stores them in the shop's products folder and
// attaches them through the editor's own rule (attachIn). Rules:
// - https only, to a host name; the connection's own DNS lookup refuses any address that isn't public (no re-resolve gap);
//   no redirects; 15 s a link in all; at most MAX_SOURCE_BYTES; the decoded format a photo format; 25 Mpx at most.
// - Three links a row (the rest in a row of their own); PHOTO_ROWS_PER_DAY rows a shop a day; a draft gone is skipped, and
//   files that could not be attached are deleted.
// - A link that fails is skipped (logged by its error's name only, never the URL): the draft keeps "Needs photos".
// - Ten links a draft, never past MAX_PHOTOS_PER_PRODUCT; a row sent again finds its photos already attached (attachIn skips).
// =============================================================================

export const PHOTO_FETCH = 'photo.fetch'
const LINK_TIMEOUT_MS = 15_000
/** Links fetched by one outbox row; the rest go in a row of their own, so no row holds the drain for long (security review). */
const LINKS_PER_ROW = 3
/** Photo rows a shop may queue a day (security review: never a way to point Frrata at someone else's host). */
export const PHOTO_ROWS_PER_DAY = 2_000
const PIXELS = 25_000_000
const FORMATS = new Set(['jpeg', 'png', 'webp', 'avif', 'gif'])
const TYPES = /^image\/(jpeg|png|webp|avif|gif)\b/i

/** Queue a draft's photo links (inside the import chunk's transaction). */
export async function enqueuePhotoLinks(tx: Tx, tenantId: string, productId: string, urls: readonly string[]): Promise<boolean> {
  const clean = urls.map(cleanPhotoUrl).filter((u): u is string => !!u).slice(0, MAX_PHOTOS_FROM_LINKS)
  if (!clean.length) return false
  const [day] = await tx.select({ n: sql<number>`count(*)::int` }).from(outbox)
    .where(and(eq(outbox.tenantId, tenantId), eq(outbox.kind, PHOTO_FETCH), gt(outbox.createdAt, new Date(Date.now() - 86_400_000))))
  if ((day?.n ?? PHOTO_ROWS_PER_DAY) >= PHOTO_ROWS_PER_DAY) return false // the draft keeps "Needs photos"
  await enqueue(tx, { tenantId, kind: PHOTO_FETCH, dedupeKey: `photo:${productId}:0`, payload: { productId, urls: clean, from: 0 } })
  return true
}

/** The connection's own lookup: every address must be public, or the connection never opens. */
function publicLookup(host: string, opts: object, cb: (err: Error | null, address: string | LookupAddress[], family?: number) => void) {
  dnsLookup(host, { all: true }, (err, addrs) => {
    if (err) return cb(err, [])
    if (!addrs.length || addrs.some((a) => !isPublicAddress(a.address))) return cb(Object.assign(new Error('not a public address'), { name: 'NotPublic' }), [])
    const all = (opts as { all?: boolean }).all
    return all ? cb(null, addrs) : cb(null, addrs[0]!.address, addrs[0]!.family)
  })
}

/** One link's bytes, or a thrown error (never followed, never past the cap). */
export function fetchPhoto(url: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    // A hard deadline for the whole link, DNS included (the socket's own timeout is only an idle one).
    const deadline = setTimeout(() => req.destroy(Object.assign(new Error('timeout'), { name: 'Timeout' })), LINK_TIMEOUT_MS)
    const done = <T,>(f: (v: T) => void) => (v: T) => { clearTimeout(deadline); f(v) }
    resolve = done(resolve); reject = done(reject)
    const req = request(url, { method: 'GET', lookup: publicLookup as never, headers: { 'user-agent': 'Frrata store import', accept: 'image/*' }, timeout: LINK_TIMEOUT_MS }, (res) => {
      if (res.statusCode !== 200) { res.resume(); return reject(Object.assign(new Error('status'), { name: `Status${res.statusCode}` })) }
      if (!TYPES.test(String(res.headers['content-type'] ?? ''))) { res.resume(); return reject(Object.assign(new Error('type'), { name: 'NotAnImage' })) }
      if (Number(res.headers['content-length'] ?? 0) > MAX_SOURCE_BYTES) { res.resume(); return reject(Object.assign(new Error('size'), { name: 'TooLarge' })) }
      const parts: Buffer[] = []
      let n = 0
      res.on('data', (b: Buffer) => { n += b.length; if (n > MAX_SOURCE_BYTES) { req.destroy(Object.assign(new Error('size'), { name: 'TooLarge' })); return } parts.push(b) })
      res.on('end', () => resolve(Buffer.concat(parts)))
      res.on('error', reject)
    })
    req.on('timeout', () => req.destroy(Object.assign(new Error('timeout'), { name: 'Timeout' })))
    req.on('error', reject)
    req.end()
  })
}

/** Make the shop's ladder of WebP sizes from a photo's bytes and store them; its NewPhoto. */
export async function storePhoto(tenantId: string, bytes: Buffer): Promise<NewPhoto> {
  const host = storeHost(BLOB_STORE_ID)
  if (!host) throw new GiveUp('photo storage is not connected')
  const img = sharp(bytes, { limitInputPixels: PIXELS, failOn: 'error' }).rotate()
  const meta = await img.metadata()
  // The bytes decide, never the server's word: only the photo formats a shop shows (an SVG or a PDF is refused).
  if (!meta.format || !FORMATS.has(meta.format)) throw Object.assign(new Error('format'), { name: 'NotAPhoto' })
  const rotated = (meta.orientation ?? 1) >= 5
  const width = (rotated ? meta.height : meta.width) ?? 0, height = (rotated ? meta.width : meta.height) ?? 0
  if (!(width > 0 && height > 0)) throw Object.assign(new Error('not an image'), { name: 'NotAnImage' })
  const id = randomUUID()
  const widths = widthsFor(width)
  for (const w of widths) {
    const out = await img.clone().resize({ width: w, withoutEnlargement: true }).webp({ quality: 80 }).toBuffer()
    await putFile(`tenants/${tenantId}/products/${id}-${w}.webp`, out, 'image/webp')
  }
  return { base: `https://${host}/tenants/${tenantId}/products/${id}`, widths, width, height }
}

export async function sendPhotoFetch(row: OutboxRow): Promise<void> {
  if (!isBlobConfigured()) throw new GiveUp('photo storage is not connected')
  const p = row.payload as { productId?: unknown; urls?: unknown; from?: unknown }
  const productId = typeof p.productId === 'string' ? p.productId : ''
  const urls = Array.isArray(p.urls) ? p.urls.filter((u): u is string => typeof u === 'string').map(cleanPhotoUrl).filter((u): u is string => !!u).slice(0, MAX_PHOTOS_FROM_LINKS) : []
  const from = typeof p.from === 'number' && Number.isInteger(p.from) && p.from >= 0 ? p.from : 0
  if (!productId || !urls.length) throw new GiveUp('a photo row without a product or links')
  // A draft an Undo (or a delete) removed meanwhile: nothing to fetch for it.
  const [there] = await withTenant(row.tenantId, (tx) => tx.select({ id: products.id }).from(products).where(and(eq(products.tenantId, row.tenantId), eq(products.id, productId))))
  if (!there) return
  const photos: NewPhoto[] = []
  for (const url of urls.slice(from, from + LINKS_PER_ROW)) {
    try { photos.push(await storePhoto(row.tenantId, await fetchPhoto(url))) } catch (e) { if (e instanceof GiveUp) throw e; console.error('[photo.fetch]', errName(e)) }
  }
  const next = from + LINKS_PER_ROW
  const r = await withTenant(row.tenantId, async (tx) => {
    const attached = photos.length ? await attachIn(tx, row.tenantId, productId, photos, { max: MAX_PHOTOS_PER_PRODUCT }) : { ok: true as const }
    if (next < urls.length) await enqueue(tx, { tenantId: row.tenantId, kind: PHOTO_FETCH, dedupeKey: `photo:${productId}:${next}`, payload: { productId, urls, from: next } })
    return attached
  })
  // Not attached (the draft went between the check and here, or it is full): its files go too, never orphans in the folder.
  if (!r.ok) { console.error('[photo.fetch] attach'); await removePhotoFiles(row.tenantId, photos, 'photo.fetch') }
}
