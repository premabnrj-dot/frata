import 'server-only'
import { shellContentOf } from '@/domains/content/bar'
import { previewPage } from '@/components/storefront/preview-body'
import { ShopShell, type Href } from '@/components/storefront/shell'
import { previewContent } from '@/lib/queries/content'
import { previewLook } from '@/lib/queries/shop-look'
import { previewCatalogue, type StoreShop } from '@/lib/queries/storefront'
import { manifestsFor } from '@/lib/themes/manifests'
import { shellNeedsCatalogue, shellPictures, themeOf } from '@/lib/themes/page-look'

// =============================================================================
// FILE: src/lib/theme-seam/preview.tsx — the seam's preview frame (S7a·16, ADR-0014): one page of the shop as shoppers
// will see it, drafts and unlisted pieces included, in its shell. Rendered by /console/preview and Studio's preview pane
// only (check:themes-imports rule 4: it reads drafts). Each page keeps its own door, tenant, base path, banner and
// metadata; Studio's binding check runs before this is called. It takes a tenant id only, never a StudioOk or an Actor,
// and reads through the shopper read modules (check:capabilities' preview pin holds this file too).
// S7b replaces this file's body (a shop's website is code then); its two callers do not change.
// =============================================================================

/** The frame's own reads (the look, the manifests, the content): a caller may start them beside its shop read (speed
 *  review F20: the shop was a stage of its own) and hand them in as `reads`. */
export const previewReads = (tenantId: string) => Promise.all([previewLook(tenantId), manifestsFor(tenantId), previewContent(tenantId)])
export type PreviewReads = Awaited<ReturnType<typeof previewReads>>

/** The page at `path` in the shop's shell, and a note on what shoppers see instead (null when they see the same).
 *  `banner` draws the strip above the header from that note; without one the shell shows the shop's own bar. */
export async function previewFrame(o: { tenantId: string; shop: StoreShop; path: string[]; href: Href; now: Date; banner?: (note: string | null) => React.ReactNode; reads?: PreviewReads }): Promise<{ frame: React.ReactNode; note: string | null }> {
  const { tenantId, shop, path, href, now, banner } = o
  const [look, src, content] = o.reads ?? await previewReads(tenantId)
  const theme = themeOf(shop, look, src)
  const { circles, strip } = shellPictures(theme, shellNeedsCatalogue(theme) ? await previewCatalogue(tenantId) : null, now)
  const { body, note } = await previewPage({ tenantId, shop, path, href, now, theme, contact: content.contact ?? undefined })
  const frame = <ShopShell shop={shop} href={href} banner={banner?.(note)} theme={theme} content={shellContentOf(content, false, now)} circles={circles} strip={strip}>{body}</ShopShell>
  return { frame, note }
}
