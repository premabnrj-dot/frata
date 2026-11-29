import Link from 'next/link'
import { PageHeader } from '@/components/layout/page-header'
import { button } from '@/components/ui/button'
import { Panel } from '@/components/ui/panel'
import { ANY_MEMBER, requireMember } from '@/lib/auth/require-member'
import { mayBringStore } from '@/lib/import/store'
import { errName } from '@/lib/log'
import { StoreImporter } from './_components/store-importer'

// =============================================================================
// FILE: src/app/(console)/console/import/page.tsx — BRING YOUR STORE (SI·1; spec docs/specs/2026-11-29-store-import.md; mockup
// docs/mockups/2026-11-29-store-import.html). Products, customers and past orders from a Shopify or WooCommerce export, in one
// run. Who: shop.import (importsPeople: a partner only before handover, never a support visit); anyone else is sent to
// Products › Import, which any member may use.
// =============================================================================

export const metadata = { title: 'Bring your store' }
export const dynamic = 'force-dynamic'

export default async function BringYourStorePage({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const auth = await requireMember(ANY_MEMBER)
  if (!auth.ok) return <Panel title={auth.message} />
  const { tenantId, role, supportSessionId } = auth.membership
  const sp = await searchParams
  const from = sp.from === 'shopify' || sp.from === 'woocommerce' ? sp.from : null
  const { may, costs } = await mayBringStore(tenantId, role, supportSessionId).catch((e) => { console.error('[import]', errName(e)); return { may: false, costs: false } })
  if (!may) return (
    <>
      <PageHeader title="Bring your store" />
      <Panel title="Ask the store’s owner or a Manager to bring the store over">
        <Link href="/console/products/import" className={button({ variant: 'secondary' })}>Import products</Link>
      </Panel>
    </>
  )
  return <StoreImporter key={from ?? 'start'} costs={costs} from={from} />
}
