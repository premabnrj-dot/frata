import { PageHeader } from '@/components/layout/page-header'
import { Section } from '@/components/layout/section'
import { Panel } from '@/components/ui/panel'
import { ViewTabs } from '@/components/ui/view-tabs'
import { requirePartner } from '@/lib/auth/require-partner'
import { listPartnerNotices } from '@/lib/db/partner-notices'
import { PartnerNoticesList } from './notices-list'

export const metadata = { title: 'Notices' }

/** Partner workspace › Notices (D·1, docs/plans/2026-12-02-partner-notices.md): the console's Notices page, same
 *  component, this partner member's own rows — a client approved/declined a change, ended the engagement, a
 *  person assigned, budget raised. All five are FYI; none needs a decision. */
export default async function PartnerNoticesPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const auth = await requirePartner()
  if (!auth.ok) return <Panel title={auth.reason === 'signed_out' ? 'Sign in to continue' : 'This email is not a Frrata partner'} />
  const list = await listPartnerNotices(auth.userId).catch(() => null)
  if (!list) return <><PageHeader title="Notices" /><Panel title="We couldn’t load this screen">Nothing was changed. Try again in a minute.</Panel></>
  const { view } = await searchParams
  const unreadCount = list.filter((n) => !n.read).length
  const shown = view === 'unread' ? list.filter((n) => !n.read) : list
  return (
    <>
      <PageHeader title="Notices" />
      <ViewTabs label="Notices" tabs={[
        { href: '/partner/notices', label: 'All', count: list.length, current: view !== 'unread' },
        { href: '/partner/notices?view=unread', label: 'Unread', count: unreadCount, current: view === 'unread' },
      ]} />
      <Section flush ariaLabel="Notices">
        <PartnerNoticesList notices={shown} now={new Date()} />
      </Section>
    </>
  )
}
