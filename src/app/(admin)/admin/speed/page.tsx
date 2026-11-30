import { PageHeader } from '@/components/layout/page-header'
import { Empty } from '@/components/ui/empty'
import { Panel } from '@/components/ui/panel'
import { ViewTabs } from '@/components/ui/view-tabs'
import { clicksFigures, filterPages, inPeriod, isMissed, isSurface, jobRows, meanWords, pageRows, periodOf, periodWindow, PERIOD_WORDS, slowestServer, slowestStatement, statementName, surfaceCards, type PageRow } from '@/domains/admin/speed-view'
import { SURFACES } from '@/domains/speed/targets'
import { databaseSpeed, realUsers, vercelSpeed } from '@/lib/admin/speed'
import { foreignKeysWithoutIndex, labPages } from '@/lib/admin/speed-extra'
import { ANY_STAFF, requireStaff } from '@/lib/auth/require-staff'
import vercelJson from '../../../../../vercel.json'
import { BackgroundTab } from './_components/background-tab'
import { DatabaseTab } from './_components/database-tab'
import { Overview } from './_components/overview'
import { PagesTab } from './_components/pages-tab'
import { Bands, PeriodChips, speedHref } from './_components/parts'

// =============================================================================
// Admin › Speed (plan docs/plans/2026-11-29-speed.md SP·0 0·12; mockup docs/mockups/2026-11-29-admin-speed.html, approved by the
// owner 2026-11-29). Staff only. Four tabs by ?tab=: Overview, Pages (a page opens beside the list by ?open=), Database,
// Background. Each source answers a typed state, so one down shows its own band and nothing else fails.
// =============================================================================

export const metadata = { title: 'Speed' }
export const dynamic = 'force-dynamic'

const TABS = [['overview', 'Overview'], ['pages', 'Pages'], ['database', 'Database'], ['background', 'Background']] as const
type Tab = (typeof TABS)[number][0]

type SP = { tab?: string; period?: string; surface?: string; state?: string; page?: string; open?: string }

export default async function SpeedPage({ searchParams }: { searchParams: Promise<SP> }) {
  const staff = await requireStaff(ANY_STAFF)
  if (!staff.ok) return <Panel title={staff.message} />
  const sp = await searchParams
  const period = periodOf(sp.period)
  const surface = isSurface(sp.surface) ? sp.surface : null
  // Today's link names a surface only: it opens Pages on that surface's missed targets.
  const tab: Tab = TABS.some(([t]) => t === sp.tab) ? sp.tab as Tab : sp.surface && !sp.tab ? 'pages' : 'overview'
  const now = new Date()
  const w = periodWindow(period, now)
  const header = (
    <>
      <PageHeader title="Speed" actions={tab === 'overview' ? <PeriodChips period={period} keep={{}} /> : undefined} />
      <ViewTabs label="Speed views" tabs={TABS.map(([t, label]) => ({ href: speedHref({ tab: t === 'overview' ? undefined : t, period: period === '28d' ? undefined : period }), label, current: t === tab }))} />
    </>
  )

  if (tab === 'database' || tab === 'background') {
    const [db, vercel, keys] = await Promise.all([databaseSpeed(staff), tab === 'background' ? vercelSpeed(staff) : null, tab === 'database' ? foreignKeysWithoutIndex(staff) : null])
    const data = vercel && (vercel.state === 'ok' ? vercel.data : vercel.state === 'failing' ? vercel.lastOk?.data ?? null : null)
    return (
      <>
        {header}
        {tab === 'database' ? <DatabaseTab db={db} foreignKeys={keys} />
          : <><Bands vercel={vercel?.state === 'not_connected' ? 'not_connected' : null} /><BackgroundTab db={db} jobs={jobRows(vercelJson.crons, data ?? null)} connected={!!data} /></>}
      </>
    )
  }

  const [users, vercel, db] = await Promise.all([realUsers(staff, w.from, w.to, w.hourly), vercelSpeed(staff), tab === 'overview' ? databaseSpeed(staff) : null])
  const vdata = vercel.state === 'ok' ? vercel.data : vercel.state === 'failing' ? vercel.lastOk?.data ?? null : null
  const bands = <Bands vercel={vercel.state === 'not_connected' ? 'not_connected' : null} visits={users.ok ? null : users.why} />
  if (!users.ok) return <>{header}{bands}</>
  const routes = inPeriod(users.routes, w.since)
  if (!routes.length) {
    return <>{header}{bands}<Empty picto="tally" title="No clicks measured yet"><p className="w-full text-small text-muted-foreground">Figures appear an hour after the first visit.</p></Empty></>
  }
  const pages = pageRows(routes, vdata)

  if (tab === 'overview') {
    const cards = surfaceCards(routes, pages)
    const { clicks, inside } = clicksFigures(routes)
    const st = db ? slowestStatement(db.sinceReset.statements) : null
    return (
      <>
        {header}{bands}
        <Overview cards={cards} clicks={clicks} inside={inside} period={period} periodWords={PERIOD_WORDS[period]}
          slowest={pages.filter((r) => r.surface !== 'shop' && r.clickP75 !== null && r.tone !== 'few').sort((a, b) => b.clickP75! - a.clickP75!).slice(0, 5)}
          server={slowestServer(pages, ['console', 'admin', 'partner'])} statement={st ? { mean: meanWords(st.meanMs), name: statementName(st) } : null} />
      </>
    )
  }

  const outside = sp.state === 'outside'
  const rows = filterPages(pages, { surface, outside })
  const counts = {
    all: pages.length, outside: pages.filter(isMissed).length,
    bySurface: Object.fromEntries(SURFACES.map((s) => [s, pages.filter((r) => r.surface === s).length])) as Record<(typeof SURFACES)[number], number>,
  }
  const open: PageRow | null = sp.open ? pages.find((r) => r.key === sp.open) ?? null : null
  const at = open ? rows.findIndex((r) => r.key === open.key) : -1
  const page = Math.max(1, Math.floor(Number(sp.page)) || 1)
  const lab = open ? await labPages() : null
  return (
    <>
      {header}{bands}
      <PagesTab all={pages} rows={rows} counts={counts} q={{ period, surface, outside, page, open: open?.key ?? null }} lab={lab} openRow={open}
        prev={at > 0 ? rows[at - 1]! : null} next={at >= 0 && at < rows.length - 1 ? rows[at + 1]! : null} />
    </>
  )
}
