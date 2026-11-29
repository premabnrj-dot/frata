import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { requireStudio, StudioUnbound, withStudio } from '@/lib/studio/with-studio'
import { previewShop } from '@/lib/queries/storefront'
import { previewFrame } from '@/lib/theme-seam/preview'

// =============================================================================
// FILE: src/app/(lookpreview)/console/studio-preview/[[...path]]/page.tsx — STUDIO'S PREVIEW PANE: THE STORE ONLY
// (owner 2026-11-23: "this should be only website preview"). The same store and the same drafts as the console's own
// preview (/console/preview), framed by the same seam (src/lib/theme-seam/preview.tsx, S7a·16), in a document with no
// console around it: this route group has no console layout, so no nav rail, no "Building for" bar, no Hand over, no Back to products.
//
// Who: requireStudio() only, so the person Studio admits, on the store they are working on (the store comes from their
// own sign-in, never from the URL: the path picks a page inside that store and nothing else). Anyone else gets a 404.
// Framed only by the console host itself (next.config.ts and middleware.ts: frame-ancestors 'self' and SAMEORIGIN here,
// DENY everywhere else and on every other host); Studio frames it sandboxed with no scripts, no forms, no popups and no
// top navigation (studio-app.tsx), so a link can only move the frame within this preview, and every console or Admin page
// refuses to be framed (DENY).
// =============================================================================

export const metadata: Metadata = { title: 'Store preview', robots: { index: false, follow: false } }
export const dynamic = 'force-dynamic'

const BASE = '/console/studio-preview'
const href = (p: string) => (p === '/' ? BASE : `${BASE}${p}`)

export default async function StudioPreview({ params }: { params: Promise<{ path?: string[] }> }) {
  const auth = await requireStudio()
  if (!auth.ok) notFound()
  // The database's own check that this person is bound to this store, as every Studio read has (tenancy review LOW):
  // a partner member whose link or assignment fails it sees nothing here. It stays first, before previewShop and the
  // seam's previewFrame (S7a·16, security review LOW), which take the tenant id only.
  const bound = await withStudio(auth, async () => true).catch((e) => { if (e instanceof StudioUnbound) return false; throw e })
  if (!bound) notFound()
  const tenantId = auth.tenantId
  const path = (await params).path ?? []
  const shop = await previewShop(tenantId)
  if (!shop) notFound()
  const now = new Date()
  return (await previewFrame({ tenantId, shop, path, href, now })).frame
}
