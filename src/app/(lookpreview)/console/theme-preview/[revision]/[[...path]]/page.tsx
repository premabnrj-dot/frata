import { previewContent } from '@/lib/queries/content'
import { shellContentOf } from '@/domains/content/bar'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { previewPage } from '@/components/storefront/preview-body'
import { ShopShell } from '@/components/storefront/shell'
import { ANY_MEMBER, requireMember } from '@/lib/auth/require-member'
import { previewCatalogue, previewShop } from '@/lib/queries/storefront'
import { previewRevision } from '@/lib/queries/shop-look'
import { shellNeedsCatalogue, shellPictures, themeOf } from '@/lib/themes/page-look'
import { manifestOf } from '@/domains/themes/source'
import { manifestsFor } from '@/lib/themes/manifests'
import { withSampleImages, sampleSetFor, withSamples } from '@/lib/themes/sample'
import { PreviewBridge } from './bridge'

// =============================================================================
// The customizer's preview of ONE revision of the member's own shop (themes spec § Preview): framed only by the
// console itself (next.config.ts: SAMEORIGIN here, DENY everywhere else), never cached, never indexed. The revision
// id comes from the URL but is read inside the member's own shop: another shop's id and a missing id both 404.
// Its own route group: no console chrome, just the shop.
// =============================================================================

export const metadata: Metadata = { title: 'Look preview', robots: { index: false, follow: false } }
export const dynamic = 'force-dynamic'

export default async function LookPreview({ params, searchParams }: { params: Promise<{ revision: string; path?: string[] }>; searchParams: Promise<{ as?: string }> }) {
  const auth = await requireMember(ANY_MEMBER)
  if (!auth.ok) notFound()
  const { revision, path = [] } = await params
  const tenantId = auth.membership.tenantId
  const [shop, rev, src, content] = await Promise.all([previewShop(tenantId), previewRevision(tenantId, revision), manifestsFor(tenantId), previewContent(tenantId)])
  if (!shop || !rev) notFound()
  const base = `/console/theme-preview/${revision}`
  const href = (p: string) => (p === '/' ? base : `${base}${p}`)
  const now = new Date()
  // A theme with samples (2.0) fills an empty shop with sample pieces and missing photos with sample scenes, here only.
  const resolved = themeOf(shop, rev, src)
  const look = manifestOf(src, resolved.key, resolved.version)?.samples
  // `?as=shop`: the shop as shoppers see it (no samples): the popup after Publish shows it behind itself.
  const asShop = (await searchParams).as === 'shop'
  const samples = !!look && !asShop
  const theme = look && samples ? withSampleImages(resolved, look, sampleSetFor(shop.sells)) : resolved
  // The checkout as the shop draws it: focused when the theme's checkout is Focused (ShopFrame's rule).
  const focused = path[0] === 'checkout' && theme.settings.checkout === 'focused'
  const cat = shellNeedsCatalogue(theme) && !focused ? await previewCatalogue(tenantId) : null
  const { circles, strip } = shellPictures(theme, cat && samples ? withSamples(cat, now, sampleSetFor(shop.sells)) : cat, now)
  const { body } = await previewPage({ tenantId, shop, path, href, now, theme, contact: content.contact ?? undefined, samples, examples: !asShop })
  return (
    <>
      {/* The page entrance wrapper, as on the shop ((shop)/template.tsx), so "Pages arrive" shows here too. */}
      <ShopShell shop={shop} href={href} theme={theme} content={shellContentOf(content, false, now)} circles={circles} strip={strip} live focused={focused}><div className="store-enter">{body}</div></ShopShell>
      <PreviewBridge />
    </>
  )
}
