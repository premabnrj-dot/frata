import 'server-only'
import { unstable_cache } from 'next/cache'
import { cache } from 'react'
import { liveFromEntry, liveOf, withdrawnKeys } from '@/domains/themes/release'
import { themeVersionRows } from '@/lib/db/platform'
import { withTenant } from '@/lib/db/tenant'
import { publishCandidates, revisionBody, revisionOf, UUID, type Revision } from '@/lib/themes/look'
import { shopCached } from './storefront'

// A shop's look (themes T1): the latest publish row, never a draft. Theme code, which S7b deletes with this file (S7a·13).
// shop* is the shop's cached look: its entry through shopCached (storefront.ts, the one cache wrapper: tenant first in
// key and tags), and the two caches check:tenant 6d allows here by key and tag, the withdrawn list and a revision's
// body. preview* is the merchant's own previews, uncached. Theme Studio TS0a: the same candidates rule
// (publishCandidates) and liveOf for both. refreshThemeVersions (the global `themes` purge) stays in storefront.ts, and
// check:tenant 6d keeps revalidateTag out of this module, which a Builder's preview imports.

export type StoredLook = { revisionId: string; themeKey: string; themeVersion: string; styleKey: string; settings: unknown }
const stored = (r: Revision | null): StoredLook | null => (r ? { revisionId: r.id, themeKey: r.themeKey, themeVersion: r.themeVersion, styleKey: r.styleKey, settings: r.settings } : null)

/** A revision of THIS shop for its own preview (a draft or an old look). Another shop's id and a missing id read the same: null. */
export const previewRevision = (tenantId: string, revisionId: string) => withTenant(tenantId, async (tx) => stored(await revisionOf(tx, tenantId, revisionId)))

/** The live look as the shop shows it, read fresh: one transaction, the same rule. */
export const previewLook = async (tenantId: string): Promise<StoredLook | null> => {
  const bad = withdrawnKeys(await themeVersionRows())
  return withTenant(tenantId, async (tx) => {
    const live = liveOf(await publishCandidates(tx, tenantId), bad)
    return live ? revisionBody(tx, tenantId, live.revisionId) : null
  })
}

// ── The shop's cached look ──────────────────────────────────────────────────────

// The host lookup's "never cache" sentinel, declared again here (instanceof needs only a class local to this file), so
// storefront.ts keeps its own private (tenancy review of S7a).
class Miss extends Error {}

// Which revision is live (liveOf), and which revision an id names, are src/lib/themes/look.ts's and release.ts's rules.
// The shop caches its recent publishes; which versions are withdrawn is one platform read for every shop (tag
// `themes`), so a withdraw is one revalidation, whatever the number of shops (T3 review).
// TS0a (speed review): the entry holds the candidates (ids) and the newest one's body, in one transaction.
type LookEntry = { candidates: { revisionId: string; themeKey: string; themeVersion: string }[]; first: StoredLook | null }
const coreLook = (tenantId: string): Promise<LookEntry> => withTenant(tenantId, async (tx) => {
  const cands = await publishCandidates(tx, tenantId)
  const first = cands[0] ? await revisionBody(tx, tenantId, cands[0].revisionId) : null
  return { candidates: cands.map((c) => ({ revisionId: c.revisionId, themeKey: c.themeKey, themeVersion: c.themeVersion })), first }
})
// Withdrawn versions only (all withdrawnKeys used), as a string[]: the cache hands back JSON, and a Set comes back as {}.
const withdrawnList = unstable_cache(async () => [...withdrawnKeys(await themeVersionRows())], ['sf-theme-withdrawn'], { tags: ['themes'], revalidate: 300 })
const withdrawnNow = cache(async () => new Set(await withdrawnList()))
/** A published revision's body (frozen: app_theme_revision_frozen), cached by tenant and id; a miss is never cached. */
const shopRevision = cache(async (tenantId: string, revisionId: string): Promise<StoredLook | null> => {
  if (!UUID.test(revisionId)) return null
  try {
    return await unstable_cache(async () => {
      const body = await withTenant(tenantId, (tx) => revisionBody(tx, tenantId, revisionId))
      if (!body) throw new Miss()
      return body
    }, ['sf', 'revision', tenantId, revisionId], { tags: [`shop:${tenantId}`, `shop:${tenantId}:revision:${revisionId}`], revalidate: 86_400 })()
  } catch (e) {
    if (e instanceof Miss) return null
    throw e
  }
})

// 'look-v2' (TS0a): a reshaped entry gets a new name (the cache outlives a deploy); Publish purges only shop:<t>:look (P11).
const shopLookEntry = shopCached('look-v2', 'look', (t) => coreLook(t))
/** The shop's live look: its newest publish not withdrawn (liveOf); a second body only when the newest is withdrawn. */
export const shopLook = async (tenantId: string): Promise<StoredLook | null> => {
  const [entry, bad] = await Promise.all([shopLookEntry(tenantId), withdrawnNow()])
  const live = liveFromEntry(entry, bad)
  return !live ? null : 'body' in live ? live.body : shopRevision(tenantId, live.fetch)
}
