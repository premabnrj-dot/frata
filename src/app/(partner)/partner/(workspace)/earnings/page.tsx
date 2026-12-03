import Link from 'next/link'
import { PageHeader } from '@/components/layout/page-header'
import { Section } from '@/components/layout/section'
import { button } from '@/components/ui/button'
import { Panel } from '@/components/ui/panel'
import { Money } from '@/components/data/numeric'
import { StatTile } from '@/components/data/facts'
import { partnerCan } from '@/domains/partners/team'
import { SHARE_IN_RUPEES, shareTotal } from '@/domains/partners/share'
import { istDayKey } from '@/domains/time/day'
import { requirePartner } from '@/lib/auth/require-partner'
import { partnerClients } from '@/lib/db/partners'
import { clientShares } from '@/lib/db/partner-bills'
import { buildClients, dayWords, failed, shareMonthLabel, shareWords } from '../_components/clients'

export const metadata = { title: 'Earnings' }

// =============================================================================
// FILE: earnings/page.tsx — Partner workspace › Earnings (plan docs/plans/2026-12-03-partner-referrals.md, task 5).
// The owner's existing client commission (clients/[link] already shows it per store), gathered onto one page with a
// total. No new money math: buildClients() and shareWords() are the same functions /partner/clients and its client
// page already use.
// =============================================================================

export default async function PartnerEarningsPage() {
  const auth = await requirePartner()
  if (!auth.ok) return <Panel title={auth.message} />
  const role = auth.partner.memberRole
  if (!partnerCan(role, 'billing')) return <><PageHeader title="Earnings" /><Panel title="Only the partner’s owner sees earnings" /></>
  const now = new Date()
  const [rows, shares] = await Promise.all([
    partnerClients(auth).catch(failed('earnings')),
    SHARE_IN_RUPEES ? clientShares(auth).catch(failed('earnings.shares')) : Promise.resolve([]),
  ])
  const actions = <Link href="/partner/earnings/about" className={button({ variant: 'secondary', size: 'sm' })}>How earnings work</Link>
  if (!rows || !shares) {
    return (<><PageHeader title="Earnings" actions={actions} />
      <Panel title="We couldn’t load your earnings" action={<Link href="/partner/earnings" className={button({ variant: 'secondary', size: 'sm' })}>Try again</Link>}>Nothing was changed. Try again in a minute.</Panel></>)
  }
  const today = istDayKey(now)
  const lastMonth = shareMonthLabel(now)
  const clients = buildClients(rows, [], shares, role, now).filter((c) => c.row.linkShareBps !== 0 && c.row.shareMonths !== null)
  const total = shareTotal(clients.map((c) => c.share ?? { kind: 'none' as const }))
  return (
    <>
      <PageHeader title="Earnings" actions={actions} meta={!SHARE_IN_RUPEES ? 'Paid by our team until statements ship' : undefined} />
      {SHARE_IN_RUPEES && total > 0 && <StatTile label="Last month, total" value={<Money paise={total} decimals={total % 100 !== 0} />} className="max-w-xs" />}
      {clients.length === 0 ? <Panel title="No client commission yet" /> : (
        <Section ariaLabel="Client commission" className="divide-y divide-line-soft">
          {clients.map((c) => (
            <div key={c.row.linkId} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="min-w-0 truncate font-medium">{c.row.name}</span>
              <span className="text-muted-foreground">{shareWords(c, lastMonth, c.shareEnds ? dayWords(istDayKey(c.shareEnds), today) : null)}</span>
            </div>
          ))}
        </Section>
      )}
    </>
  )
}
