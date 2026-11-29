import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { OpeningSoon } from '@/components/storefront/pages'
import { previewPage } from '@/components/storefront/preview-body'
import { ShopShell } from '@/components/storefront/shell'
import { Panel } from '@/components/ui/panel'
import { requireCapability } from '@/lib/auth/require-capability'
import { previewTenantOf } from '@/lib/db/actor'
import { previewCatalogue, previewLook, previewShop } from '@/lib/queries/storefront'
import { shellNeedsCatalogue, shellPictures, themeOf } from '@/lib/themes/page-look'
import { manifestsFor } from '@/lib/themes/manifests'
import { previewContent } from '@/lib/queries/content'
import { shellContentOf } from '@/domains/content/bar'

// The merchant's own shop, as shoppers will see it — drafts and unlisted
// pieces included, never cached, never indexed (storefront spec § Preview).
// Same views as the shop; the tenant is the member's, from requireCapability('preview.read'). A partner's Builder sees it
// too (T1c; owner 2026-11-15, question 5): the shopper read path, whose output is what shoppers would see, so it runs as
// frata_app through the one sanctioned unwrap, previewTenantOf (check:capabilities).
export const metadata: Metadata = { title: 'Preview', robots: { index: false, follow: false } }
export const dynamic = 'force-dynamic'

const BASE = '/console/preview'
const href = (p: string) => (p === '/' ? BASE : `${BASE}${p}`)

export default async function Preview({ params }: { params: Promise<{ path?: string[] }> }) {
  const cap = await requireCapability('preview.read')
  if (!cap.ok) return <Panel title={cap.message} />
  const tenantId = cap.kind === 'builder' ? previewTenantOf(cap.actor) : cap.auth.membership.tenantId
  const path = (await params).path ?? []
  // The shop, its look, the manifests and its content together (speed review F20: the shop was a stage of its own).
  const [shop, look, src, content] = await Promise.all([previewShop(tenantId), previewLook(tenantId), manifestsFor(tenantId), previewContent(tenantId)])
  if (!shop) notFound()
  const now = new Date()
  const theme = themeOf(shop, look, src)
  const { circles, strip } = shellPictures(theme, shellNeedsCatalogue(theme) ? await previewCatalogue(tenantId) : null, now)
  const { body, note } = await previewPage({ tenantId, shop, path, href, now, theme, contact: content.contact ?? undefined })

  const banner = (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 bg-store-ink px-4 py-2 text-sm text-store-paper">
      <span className="font-medium">Preview</span>
      <span className="opacity-80">{shop.publishedAt ? 'Your store is open.' : 'Shoppers see “Opening soon” until your store opens.'} Drafts show here. Shoppers never see them.</span>
      {note && <span className="w-full">{note}</span>}
      <Link href="/console/products" className="ml-auto underline">Back to products</Link>
    </div>
  )
  return (
    <div className="-m-4 sm:-m-6">
      <ShopShell shop={shop} href={href} banner={banner} theme={theme} content={shellContentOf(content, false, now)} circles={circles} strip={strip}>{body}</ShopShell>
      {!shop.publishedAt && <details className="mx-4 my-6 text-sm"><summary className="cursor-pointer">What shoppers see now</summary><OpeningSoon shop={shop} href={href} /></details>}
    </div>
  )
}
