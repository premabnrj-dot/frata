import 'server-only'
import { and, eq, gt, inArray, isNull, lt, lte, sql } from 'drizzle-orm'
import type { Tx } from '@/lib/db'
import { withTenant } from '@/lib/db/tenant'
import { planVersions, plans, tenantPlans } from '@/lib/db/schema'
import { products, productVideos, videos } from '@/lib/db/schema-catalogue'
import { enqueue } from '@/lib/outbox'
import { capPlan, isLive, MAX_LIVE, mp4Of, notReadyAfterMs, PRODUCT_VIDEO_CAPS, PRODUCT_VIDEO_FAILS_PER_DAY, PRODUCT_VIDEO_PER_HOUR, videoState, type VideoRow, type VideoState, type VideoUse } from '@/domains/video/state'

// =============================================================================
// FILE: src/lib/queries/videos.ts — a shop's videos (V1, docs/plans/2026-11-09-video-v1.md; access drizzle/0081).
// Every function takes the caller's withTenant transaction: the row policy keeps it to the shop. Mux is never called
// here: a pending row is committed before the upload is asked for (ADR-0008), and deletes and cancels are outbox rows
// in the same transaction as the change (ADR-0006).
// =============================================================================

/** Uploads a shop may START, in every state (removed and failed count: each one may have cost Frrata). Loops (V1). */
export const PER_DAY = 10, PER_DAY_TRIAL = 3, PER_MONTH = 30
// Product videos (PV·1) count their own rows only, so neither use eats the other's; their caps are by plan
// (src/domains/video/state.ts PRODUCT_VIDEO_CAPS, owner 2026-11-10).

export const ROW = {
  id: videos.id, uploadId: videos.uploadId, assetId: videos.assetId, playbackId: videos.playbackId, muxEnv: videos.muxEnv,
  durationMs: videos.durationMs, width: videos.width, height: videos.height, createdAt: videos.createdAt, readyAt: videos.readyAt,
  mp4ReadyAt: videos.mp4ReadyAt, erroredAt: videos.erroredAt, error: videos.error, removedAt: videos.removedAt, use: videos.use, mp4: videos.mp4,
}
export type Video = Omit<VideoRow, 'use'> & { id: string; assetId: string | null; muxEnv: string; durationMs: number | null; width: number | null; height: number | null; use: VideoUse }
const asVideo = <T extends { use: string }>(r: T) => ({ ...r, use: (r.use === 'product' ? 'product' : 'loop') as VideoUse })

export async function videoOf(tx: Tx, tenantId: string, id: string): Promise<Video | null> {
  const [v] = await tx.select(ROW).from(videos).where(and(eq(videos.tenantId, tenantId), eq(videos.id, id)))
  return v ? asVideo(v) : null
}

/**
 * A pending row, under the shop's caps, read and written under a per-shop lock so two starts can't race past them
 * (security review finding 1). The caller commits it, then asks Mux for the upload.
 */
export async function startVideo(tx: Tx, tenantId: string, memberId: string, muxEnv: string, now: Date, use: VideoUse = 'loop',
  /** A product video: its product (the shop's own, checked by the caller) and the video it replaces, if any. */
  product?: { productId: string; replaces?: string }): Promise<{ ok: true; id: string; replaced?: boolean } | { ok: false; error: string }> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('videos:' || ${tenantId}))`)
  const dayAgo = new Date(now.getTime() - 86_400_000), monthAgo = new Date(now.getTime() - 30 * 86_400_000)
  const recent = (await tx.select(ROW).from(videos).where(and(eq(videos.tenantId, tenantId), gt(videos.createdAt, monthAgo), eq(videos.use, use)))).map(asVideo)
  const [plan] = await tx.select({ trialEndsAt: tenantPlans.trialEndsAt, code: plans.code }).from(tenantPlans)
    .leftJoin(planVersions, eq(planVersions.id, tenantPlans.planVersionId)).leftJoin(plans, eq(plans.id, planVersions.planId))
    .where(and(eq(tenantPlans.tenantId, tenantId), lte(tenantPlans.startsAt, now))).orderBy(sql`${tenantPlans.startsAt} desc`).limit(1)
  const onTrial = !!plan?.trialEndsAt && plan.trialEndsAt > now
  if (use === 'product') {
    if (!product) return { ok: false, error: 'Choose a product.' }
    return startProduct(tx, tenantId, memberId, muxEnv, now, recent, capPlan(plan?.code ?? null, onTrial), product)
  }
  const today = recent.filter((v) => v.createdAt > dayAgo).length
  if (today >= (onTrial ? PER_DAY_TRIAL : PER_DAY)) return { ok: false, error: onTrial ? 'Three videos a day on a trial. Try again tomorrow.' : 'Ten videos a day. Try again tomorrow.' }
  if (recent.length >= PER_MONTH) return { ok: false, error: 'Thirty videos a month. Remove one you don’t use, or try again next month.' }
  const live = (await tx.select(ROW).from(videos).where(and(eq(videos.tenantId, tenantId), isNull(videos.removedAt), eq(videos.use, 'loop')))).map(asVideo)
  if (live.filter((v) => isLive(v, now)).length >= MAX_LIVE) return { ok: false, error: 'Your store holds 20 videos. Remove one first.' }
  // Only these three columns: the app may insert nothing else (drizzle/0081, tenancy audit H1), and drizzle's insert
  // would name every column (as DEFAULT), which Postgres checks too.
  const [r] = await tx.execute<{ id: string }>(sql`insert into videos (tenant_id, mux_env, created_by) values (${tenantId}, ${muxEnv}, ${memberId}) returning id`) as unknown as { id: string }[]
  return { ok: true, id: r!.id }
}

/** startVideo for a product's video, under the lock: one per product (a replace names the video it replaces, so a
 *  second tab can't drop one unseen), its own caps, then the row (use = 'product') and its link. Every refusal comes
 *  BEFORE the insert, so a refused start costs the shop nothing (security review MED-1, 2026-11-10). A net first:
 *  product videos nothing links, past their window, are released. */
async function startProduct(tx: Tx, tenantId: string, memberId: string, muxEnv: string, now: Date, recent: Video[], plan: ReturnType<typeof capPlan>,
  product: { productId: string; replaces?: string }): Promise<{ ok: true; id: string; replaced: boolean } | { ok: false; error: string }> {
  const current = await productVideoFor(tx, tenantId, product.productId)
  if (current && current.id !== product.replaces) return { ok: false, error: 'One video per product · Replace it' }
  await releaseProductVideos(tx, tenantId, now)
  const C = PRODUCT_VIDEO_CAPS[plan], dayAgo = now.getTime() - 86_400_000, hourAgo = now.getTime() - 3_600_000
  const today = recent.filter((v) => v.createdAt.getTime() > dayAgo)
  if (today.filter((v) => v.error === 'too_long' || v.error === 'too_short' || v.error === 'too_small').length >= PRODUCT_VIDEO_FAILS_PER_DAY) return { ok: false, error: 'Three videos didn’t fit today. Check the length (6 seconds to a minute) and try again tomorrow.' }
  if (recent.filter((v) => v.createdAt.getTime() > hourAgo).length >= PRODUCT_VIDEO_PER_HOUR) return { ok: false, error: `${PRODUCT_VIDEO_PER_HOUR} videos in the last hour. Try again shortly.` }
  if (today.length >= C.perDay) return { ok: false, error: `${C.perDay} videos a day on your plan. Try again tomorrow.` }
  if (recent.length >= C.perMonth) return { ok: false, error: `${C.perMonth} videos a month on your plan.` }
  const live = (await tx.select(ROW).from(videos).where(and(eq(videos.tenantId, tenantId), isNull(videos.removedAt), eq(videos.use, 'product')))).map(asVideo)
  if (live.filter((v) => isLive(v, now)).length >= C.live) return { ok: false, error: `Your store holds ${C.live} product videos on its plan. Remove one first.` }
  if (current) await unlinkProductVideo(tx, tenantId, product.productId, now)
  const [r] = await tx.execute<{ id: string }>(sql`insert into videos (tenant_id, mux_env, created_by, use) values (${tenantId}, ${muxEnv}, ${memberId}, 'product') returning id`) as unknown as { id: string }[]
  await linkProductVideo(tx, tenantId, product.productId, r!.id)
  return { ok: true, id: r!.id, replaced: !!current }
}

/** A product's video: its link and the video row (product videos only). */
export async function productVideoFor(tx: Tx, tenantId: string, productId: string): Promise<(Video & { posterMs: number; button: string }) | null> {
  const [r] = await tx.select({ ...ROW, posterMs: productVideos.posterMs, button: productVideos.button }).from(productVideos)
    .innerJoin(videos, and(eq(videos.tenantId, productVideos.tenantId), eq(videos.id, productVideos.videoId)))
    .where(and(eq(productVideos.tenantId, tenantId), eq(productVideos.productId, productId), eq(videos.use, 'product'))).limit(1)
  return r ? asVideo(r) : null
}

/** A product of this shop, by id (its handle, for the product's cache tag), read in the caller's transaction. */
export async function productOfShop(tx: Tx, tenantId: string, productId: string): Promise<{ id: string; handle: string; title: string } | null> {
  const [p] = await tx.select({ id: products.id, handle: products.handle, title: products.title }).from(products)
    .where(and(eq(products.tenantId, tenantId), eq(products.id, productId))).limit(1)
  return p ?? null
}

/** The cover frame and the button's words (the only columns the app may update, drizzle/0090). */
export async function setProductVideo(tx: Tx, tenantId: string, productId: string, change: { posterMs?: number; button?: string }): Promise<boolean> {
  const r = await tx.update(productVideos).set(change).where(and(eq(productVideos.tenantId, tenantId), eq(productVideos.productId, productId))).returning({ v: productVideos.videoId })
  return r.length > 0
}

/** The console's read of a product's video (its own short transaction): the page and the status poll. */
export const productVideoOf = (tenantId: string, productId: string) => withTenant(tenantId, (tx) => productVideoFor(tx, tenantId, productId))

/** Link a new product video (the start's own row) to its product. */
export async function linkProductVideo(tx: Tx, tenantId: string, productId: string, videoId: string) {
  await tx.insert(productVideos).values({ tenantId, productId, videoId })
}

/** Let a product's video go: the link goes, the row is removed and its Mux side queued (removeVideo). */
export async function unlinkProductVideo(tx: Tx, tenantId: string, productId: string, now: Date): Promise<boolean> {
  const v = await productVideoFor(tx, tenantId, productId)
  if (!v) return false
  await tx.delete(productVideos).where(and(eq(productVideos.tenantId, tenantId), eq(productVideos.productId, productId)))
  await removeVideo(tx, tenantId, v, now)
  return true
}

/**
 * The net for product videos (architecture and security reviews 2026-11-10): rows nothing links (a crash between the
 * row and its link, a product removed outside the app), and linked rows that failed, once past their upload window
 * plus an hour, are released: unlinked, removed, their Mux side queued.
 */
export async function releaseProductVideos(tx: Tx, tenantId: string, now: Date): Promise<number> {
  const cutoff = new Date(now.getTime() - notReadyAfterMs('product') - 3_600_000)
  const rows = (await tx.select({ ...ROW, productId: productVideos.productId }).from(videos)
    .leftJoin(productVideos, and(eq(productVideos.tenantId, videos.tenantId), eq(productVideos.videoId, videos.id)))
    .where(and(eq(videos.tenantId, tenantId), eq(videos.use, 'product'), isNull(videos.removedAt), lt(videos.createdAt, cutoff)))).map(asVideo)
  let n = 0
  for (const v of rows) {
    if (v.productId && videoState(v, now).kind !== 'failed') continue
    if (v.productId) await tx.delete(productVideos).where(and(eq(productVideos.tenantId, tenantId), eq(productVideos.videoId, v.id)))
    await removeVideo(tx, tenantId, v, now); n++
  }
  return n
}

/** Mux answered with the upload: the row now knows it (the webhook definer routes by it). */
export async function setUpload(tx: Tx, tenantId: string, id: string, uploadId: string) {
  await tx.update(videos).set({ uploadId }).where(and(eq(videos.tenantId, tenantId), eq(videos.id, id), isNull(videos.uploadId)))
}

/** The upload couldn't be made, or Mux said the asset failed: "Didn't work". */
export async function failVideo(tx: Tx, tenantId: string, id: string, error: string, now: Date) {
  await tx.update(videos).set({ erroredAt: now, error: error.slice(0, 40) }).where(and(eq(videos.tenantId, tenantId), eq(videos.id, id), isNull(videos.erroredAt)))
}

/** Queue the Mux asset's deletion (the sender confirms with Mux that it is this row's before deleting). */
export const queueAssetDelete = (tx: Tx, tenantId: string, videoId: string) =>
  enqueue(tx, { tenantId, kind: 'mux.asset.delete', dedupeKey: `mux.asset.delete:${videoId}`, payload: { videoId } })

/**
 * Removed for good: the row says so and the Mux side is queued in the same transaction (an asset is deleted, an upload
 * still open is closed). Used by Cancel, and at publish or discard for videos nothing references any more.
 */
export async function removeVideo(tx: Tx, tenantId: string, v: Pick<Video, 'id' | 'uploadId' | 'assetId' | 'removedAt'>, now: Date) {
  if (!v.removedAt) await tx.update(videos).set({ removedAt: now }).where(and(eq(videos.tenantId, tenantId), eq(videos.id, v.id), isNull(videos.removedAt)))
  if (v.assetId) await queueAssetDelete(tx, tenantId, v.id)
  else if (v.uploadId) await enqueue(tx, { tenantId, kind: 'mux.upload.cancel', dedupeKey: `mux.upload.cancel:${v.id}`, payload: { videoId: v.id } })
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The console's field: one video's state, derived. */
export async function videoStatus(tx: Tx, tenantId: string, id: string, now: Date, use: VideoUse = 'loop'): Promise<(VideoState & { durationMs: number | null; width: number | null; height: number | null }) | null> {
  const v = await videoOf(tx, tenantId, id)
  // One use per caller (PV·1): the Look's field never reads a product's video, nor the reverse.
  return v && v.use === use ? { ...videoState(v, now), durationMs: v.durationMs, width: v.width, height: v.height } : null
}

/** The status read the console polls while a video is getting ready (its own short transaction). */
export const videoStatusFor = (tenantId: string, id: string, now: Date, use: VideoUse = 'loop') => withTenant(tenantId, (tx) => videoStatus(tx, tenantId, id, now, use))

/** For the shop: the playable videos among these ids (the live look's), id → playback id, size and MP4. */
export async function playableVideos(tx: Tx, tenantId: string, ids: string[], now: Date): Promise<Record<string, { playbackId: string; width: number | null; height: number | null; mp4: string }>> {
  const valid = ids.filter((i) => UUID.test(i)).slice(0, 40)
  if (!valid.length) return {}
  const rows = (await tx.select(ROW).from(videos).where(and(eq(videos.tenantId, tenantId), inArray(videos.id, valid), isNull(videos.removedAt), eq(videos.use, 'loop')))).map(asVideo)
  const out: Record<string, { playbackId: string; width: number | null; height: number | null; mp4: string }> = {}
  // TS1b: which MP4 it plays (a V1 loop's `highest`, a newer loop's sized one).
  for (const v of rows) { const s = videoState(v, now); if (s.kind === 'playable') out[v.id] = { playbackId: s.playbackId, width: v.width, height: v.height, mp4: mp4Of(v) } }
  return out
}

/** The shop's read (cached in storefront.ts shopVideos) and the preview's (uncached): ids are the look's, comma-joined. */
export const playableVideosFor = (tenantId: string, key: string) => withTenant(tenantId, (tx) => playableVideos(tx, tenantId, key ? key.split(',') : [], new Date()))
export const previewVideos = playableVideosFor
