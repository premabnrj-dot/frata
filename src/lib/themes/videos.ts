import 'server-only'
import { and, eq, inArray, isNull, lt, sql } from 'drizzle-orm'
import type { Tx } from '@/lib/db'
import { shopThemePublishes, shopThemeRevisions } from '@/lib/db/schema-themes'
import { videos } from '@/lib/db/schema-catalogue'
import { ROW, UUID, removeVideo } from '@/lib/queries/videos'

// =============================================================================
// FILE: src/lib/themes/videos.ts — the Look's loop videos: which a shop's saved looks still reference, and the release of
// the rest. Cut out of src/lib/queries/videos.ts in S7a·10 (docs/plans/2026-11-29-s7a-theme-shared-parts.md): they read
// shop_theme_revisions and shop_theme_publishes, so they live with theme code and S7b deletes them with the folder.
// =============================================================================

/** Publishes an Undo can still reach: their looks keep their videos (beyond them, history shows the photo). */
const KEEP_PUBLISHES = 5

/** The videos the shop's open draft or its recent publishes reference (speed review: never every revision ever). */
async function referenced(tx: Tx, tenantId: string): Promise<Set<string>> {
  const rows = await tx.execute<{ id: string }>(sql`
    select distinct s->'video'->>'id' as id
    from ${shopThemeRevisions} r, jsonb_array_elements(coalesce(r.settings->'home', '[]'::jsonb)) s
    where r.tenant_id = ${tenantId} and jsonb_typeof(s->'video') = 'object'
      and (r.id in (select p.revision_id from ${shopThemePublishes} p where p.tenant_id = ${tenantId} order by p.published_at desc limit ${KEEP_PUBLISHES})
           or not exists (select 1 from ${shopThemePublishes} p where p.tenant_id = ${tenantId} and p.revision_id = r.id))`)
  return new Set((rows as unknown as { id: string }[]).map((r) => r.id).filter(Boolean))
}

/** Young rows may be mid-upload, not yet saved into the draft: they are left alone until the upload window is long shut. */
const SETTLED_MS = 2 * 60 * 60_000

/**
 * At publish and at discard: every video neither the draft nor a recent publish references, and older than an upload
 * could still be, is removed and its Mux side queued. Draft edits (Replace, Remove) only detach; nothing is deleted
 * while Undo can come back to it (architecture review 2026-11-09, finding 5).
 */
export async function releaseUnusedVideos(tx: Tx, tenantId: string, now: Date): Promise<number> {
  const used = await referenced(tx, tenantId)
  const cutoff = new Date(now.getTime() - SETTLED_MS)
  // Loops only (PV·1): a product's video is never the Look's to release (releaseProductVideos is its net).
  const rows = await tx.select(ROW).from(videos).where(and(eq(videos.tenantId, tenantId), isNull(videos.removedAt), lt(videos.createdAt, cutoff), eq(videos.use, 'loop')))
  const gone = rows.filter((v) => !used.has(v.id))
  for (const v of gone) await removeVideo(tx, tenantId, v, now)
  return gone.length
}

/**
 * The save check (architecture review minor): a video id in a saved look must be one of this shop's own rows, not
 * removed. Anything else is dropped from the section (the photo shows). Ids that aren't uuids never reach the query.
 */
export async function cleanVideos<L extends { home?: unknown[] }>(tx: Tx, tenantId: string, layer: L): Promise<L> {
  const idOf = (s: unknown) => { const id = (s as { video?: { id?: unknown } } | null)?.video?.id; return typeof id === 'string' && UUID.test(id) ? id : null }
  const ids = (layer.home ?? []).flatMap((s) => { const id = idOf(s); return id ? [id] : [] })
  const ok = ids.length ? new Set((await tx.select({ id: videos.id }).from(videos).where(and(eq(videos.tenantId, tenantId), inArray(videos.id, ids), isNull(videos.removedAt), eq(videos.use, 'loop')))).map((r) => r.id)) : new Set<string>()
  const home = (layer.home ?? []).map((s) => {
    if ((s as { video?: unknown } | null)?.video === undefined) return s
    const id = idOf(s)
    if (id && ok.has(id)) return s
    const { video: _drop, ...rest } = s as Record<string, unknown>
    return rest
  })
  return layer.home ? { ...layer, home } : layer
}
