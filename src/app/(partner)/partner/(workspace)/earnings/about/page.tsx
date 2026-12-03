import { PageHeader } from '@/components/layout/page-header'
import { Section } from '@/components/layout/section'
import { Panel } from '@/components/ui/panel'
import { partnerCan } from '@/domains/partners/team'
import { PARTNER_TERMS } from '@/domains/partners/terms'
import { requirePartner } from '@/lib/auth/require-partner'

export const metadata = { title: 'How earnings work' }

// =============================================================================
// FILE: earnings/about/page.tsx — "How earnings work" (plan docs/plans/2026-12-03-partner-referrals.md, task 6).
// What's actually built: PARTNER_TERMS' flat rate, no slab. No new fact — every figure here is that one constant.
// =============================================================================

export default async function HowEarningsWorkPage() {
  const auth = await requirePartner()
  if (!auth.ok) return <Panel title={auth.message} />
  if (!partnerCan(auth.partner.memberRole, 'billing')) return <><PageHeader title="How earnings work" /><Panel title="Only the partner’s owner sees earnings" /></>
  const rows: { name: string; sub?: string; value: string }[] = [
    { name: 'Share of what Frrata collects', value: `${PARTNER_TERMS.shareBps / 100}%` },
    { name: 'Runs for', sub: "from the store's first opening", value: `${PARTNER_TERMS.shareMonths} months` },
    { name: 'If you are removed', sub: 'then stops', value: `${PARTNER_TERMS.noticeDays} days` },
    { name: 'Paid', value: 'by our team, by hand' },
  ]
  return (
    <>
      <PageHeader title="How earnings work" />
      <Section ariaLabel="Client commission" className="max-w-xl divide-y divide-line-soft">
        {rows.map((r) => (
          <div key={r.name} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span className="min-w-0"><span className="font-medium">{r.name}</span>{r.sub && <span className="block text-sm text-muted-foreground">{r.sub}</span>}</span>
            <span className="text-muted-foreground">{r.value}</span>
          </div>
        ))}
      </Section>
    </>
  )
}
