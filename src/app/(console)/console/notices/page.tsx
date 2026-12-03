import Link from 'next/link'
import { PageHeader } from '@/components/layout/page-header'
import { Section } from '@/components/layout/section'
import { Panel } from '@/components/ui/panel'
import { ViewTabs } from '@/components/ui/view-tabs'
import { requireMember } from '@/lib/auth/require-member'
import { CONSOLE_ROLES } from '@/domains/tenancy/roles'
import { listNotices } from '@/lib/queries/notices'
import { decidesBrand } from '@/domains/brand/who'
import { NoticesList } from './notices-list'

export const metadata = { title: 'Notices' }

/** Console › Notices (D·1 redesign, docs/plans/2026-12-02-partner-notices.md): newest first, grouped by day,
 *  All/Unread; opening a notice's drawer marks it read, not rendering the list. */
export default async function NoticesPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const auth = await requireMember(CONSOLE_ROLES)
  if (!auth.ok) return <Panel title={auth.message} />
  const list = await listNotices(auth.membership.tenantId, auth.userId, auth.membership.role, auth.membership.tenantName)
    .catch(() => null)
  if (!list) return <><PageHeader title="Notices" /><Panel title="We couldn’t load this screen">Nothing was changed. Try again in a minute.</Panel></>
  const now = new Date()
  const { view } = await searchParams
  const unreadCount = list.filter((n) => !n.read).length
  const shown = view === 'unread' ? list.filter((n) => !n.read) : list
  const decides = decidesBrand(auth.membership.role, auth.membership.supportSessionId)
  return (
    <>
      <PageHeader title="Notices" actions={<Link href="/console/settings/notifications" className="text-sm underline underline-offset-4">Your notifications</Link>} />
      <ViewTabs label="Notices" tabs={[
        { href: '/console/notices', label: 'All', count: list.length, current: view !== 'unread' },
        { href: '/console/notices?view=unread', label: 'Unread', count: unreadCount, current: view === 'unread' },
      ]} />
      <Section flush ariaLabel="Notices">
        <NoticesList notices={shown} decides={decides} now={now} />
      </Section>
    </>
  )
}
