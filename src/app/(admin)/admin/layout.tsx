import { railFrom } from '@/components/shell/rail'
import { cookies } from 'next/headers'
import Link from 'next/link'
import { Suspense } from 'react'
import type { Metadata } from 'next'
import { AppShell } from '@/components/shell/app-shell'
import type { NavItem } from '@/components/shell/nav'
import { NavPill } from '@/components/shell/nav'
import { todayCounts } from '@/lib/admin/today'
import { speedBreaches } from '@/lib/admin/speed'
import { outsideSurfaces } from '@/domains/admin/speed-view'
import type { TodayArea } from '@/domains/admin/today'
import { button } from '@/components/ui/button'
import { Panel } from '@/components/ui/panel'
import { adminHealth } from '@/lib/admin/health'
import { ADMIN_ONLY, ANY_STAFF, requireStaff, type StaffOk } from '@/lib/auth/require-staff'
import { requireMember, ANY_MEMBER } from '@/lib/auth/require-member'
import { gateState } from '@/lib/admin/passkeys'
import { StaffGate } from '@/components/passkeys/lazy-gates'
import { signOutAction } from './sign-out/actions'
import { Toaster } from '@/components/ui/toast'
import { Banner } from '@/components/ui/banner'
import { Icon } from '@/components/icons/icon'
import { isMasterAdmin } from '@/domains/tenancy/staff-words'
import { passkeys } from '@/lib/auth/session'
import { TurnPasskeysOn } from './staff/passkeys-switch'
import { RateBanner } from './_components/rate-banner'
import { errName } from '@/lib/log'
import { newestRateDay } from '@/lib/admin/fx-rate'
import { rateState } from '@/domains/studio/rate-state'
import { istDayKey } from '@/domains/time/day'

export const dynamic = 'force-dynamic'

/** Tab titles "Merchants · Frrata Admin" (rule 11). */
export const metadata: Metadata = { title: { template: '%s · Frrata Admin', default: 'Frrata Admin' } }

/** When this instance last saw Admin's database answer; within the minute after, the layout does not ask again. */
let healthyUntil = 0
const HEALTH_KEEP_MS = 60_000

/** One nav item's count of what waits in it (Neel N4), from the one gather a request (todayCounts); none on failure. */
async function AdminCount({ counts, area }: { counts: Promise<Partial<Record<TodayArea, number>> | null>; area: TodayArea }) {
  const n = (await counts)?.[area]
  return n ? <NavPill n={n} label="waiting" /> : null
}

/** Speed's count: the surfaces outside their target over 28 days (mockup docs/mockups/2026-11-29-admin-speed.html); none when it can't be read. */
async function SpeedCount({ staff }: { staff: StaffOk }) {
  const n = await speedBreaches(staff, new Date()).then((b) => outsideSurfaces(b).length).catch(() => 0)
  return n ? <NavPill n={n} label="outside target" /> : null
}

/** The frame and the refusal. ⚠️ It guards nothing below: every page calls requireStaff itself. */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const staff = await requireStaff(ANY_STAFF)
  // Staff passkeys (ADR-0007 amended 2026-11-12): no page renders until this browser session has passed the check.
  if (!staff.ok && staff.reason === 'needs_passkey') {
    const state = await gateState(staff.identity).catch(() => 'error' as const)
    if (state === 'error') return <main data-shell data-neel="" className="p-6"><Panel title="Frrata Admin cannot reach the database">Try again in a minute.</Panel></main>
    return <Toaster calm><StaffGate email={staff.identity.email} state={state}
      signOut={<form action={signOutAction}><button type="submit" className="text-sm underline underline-offset-4">Sign out</button></form>} /></Toaster>
  }
  if (!staff.ok) {
    return (
      <main data-shell data-neel="" className="p-6">
        <Panel title={staff.reason === 'not_configured' ? staff.message : 'Frrata Admin is for Frrata staff'}
          action={<Link href="/console" className={button({ variant: 'secondary' })}>Go to your console</Link>}>
          {staff.reason === 'not_configured' && <>Set <code>ADMIN_DATABASE_URL</code> in Vercel (Production), then redeploy.</>}
        </Panel>
      </main>
    )
  }
  // One `select 1` an instance a minute at most (speed plan 1·8: it ran before every Admin page); a page whose own read
  // fails still says so in its own panel meanwhile.
  const health = Date.now() < healthyUntil ? { ok: true as const } : await adminHealth(staff)
  if (health.ok) healthyUntil = Date.now() + HEALTH_KEEP_MS
  if (!health.ok) {
    return (
      <main data-shell data-neel="" className="p-6">
        <Panel title={health.why === 'login_refused' ? 'Frrata Admin cannot sign in to the database' : 'Frrata Admin cannot reach the database'}>
          {health.why === 'login_refused'
            ? <>Supabase refused the <code>frata_admin</code> login. Set its password in the SQL Editor (<code>alter role frata_admin with password &apos;…&apos;</code>). Use the same value in <code>ADMIN_DATABASE_URL</code> in Vercel, then redeploy. See docs/setup.md § 6.</>
            : <>Check <code>ADMIN_DATABASE_URL</code> in Vercel points at the Transaction pooler (port 6543), then redeploy.</>}
        </Panel>
      </main>
    )
  }
  // The nav's counts stream (speed plan 1·8): the frame never waits for Today's sources, each item's pill fills in when
  // they answer. The rest at once (speed review on the plan): neither waits on the other.
  const counts = todayCounts(staff).catch(() => null)
  const [own, pk, newest] = await Promise.all([requireMember(ANY_MEMBER), passkeys(),
    newestRateDay().catch((e) => { console.error('[admin] rate', errName(e)); return undefined })])
  // The dollar rate (V3b K2, mockup docs/mockups/2026-11-24-v3b-first.html § 1): ageing from its third day, then stopped.
  // One banner at a time (Neel § Banners): Studio stopped first, then passkeys off, then the rate ageing.
  // A failed read shows no rate banner (the reserve refuses on its own; Admin keeps working): logged by the reader's caller.
  const rate = newest === undefined ? null : rateState(newest, istDayKey(new Date()))
  const rateFirst = !!rate && (rate.kind === 'none' || rate.kind === 'lapsed' || rate.kind === 'last')
  const rateAfter = !!rate && rate.kind === 'ageing'
  const ownStore = own.ok && !own.membership.supportSessionId ? own.membership.tenantName : null
  // The same shell as the console; Admin differs only in chrome (ink, reversed mark, STAFF). Neel N4 (owner-approved
  // mockup): Today first, then four groups, each item with the count of what waits in it (todayCounts, the same list
  // Today shows, filtered by this person's role; none when it can't be read).
  const item = (href: string, label: string, icon: NavItem['icon'], key?: TodayArea): NavItem => ({ href, label, icon, ...(key ? { badge: <Suspense fallback={null}><AdminCount counts={counts} area={key} /></Suspense> } : {}) })
  const today = item('/admin', 'Today', 'home', 'today')
  const merchants = item('/admin/merchants', 'Merchants', 'merchants', 'merchants')
  const trialsItem = item('/admin/trials', 'Trials', 'activity', 'trials')
  const offersItem = item('/admin/offers', 'Offers', 'offers')
  const namesItem = item('/admin/names', 'Names', 'address', 'names')
  // Storefront API (SA1b mockup § Admin): stores whose own website reads nothing count here and on Today.
  const apiItem = item('/admin/storefront-api', 'Storefront API', 'code', 'storefront_api')
  const partnersItem = item('/admin/partners', 'Partners', 'partners', 'partners')
  const staffItem = item('/admin/staff', 'Staff', 'staff', 'staff')
  const plans = item('/admin/plans', 'Plans', 'plans')
  const billingItem = item('/admin/billing', 'Billing', 'payments', 'billing')
  // Costs is a master admin's page; support staff are not shown it (the page and every action refuse them too).
  const costsItems = (ADMIN_ONLY as readonly string[]).includes(staff.role) ? [item('/admin/costs', 'Costs', 'costs', 'costs'), item('/admin/cashflow', 'Cashflow', 'cashflow', 'cash'), item('/admin/rate', 'Dollar rate', 'bank')] : []
  const appsItem = item('/admin/apps', 'Apps', 'apps')
  const ekcodeItem = item('/admin/ekcode', 'EkCode', 'people')
  const themesItem = item('/admin/themes', 'Themes', 'themes', 'themes')
  const noticesItem = item('/admin/notices', 'Notices', 'bell')
  const emailItem = item('/admin/email', 'Email health', 'messages')
  const infraItem = item('/admin/infrastructure', 'Infrastructure', 'risk')
  const speedItem: NavItem = { href: '/admin/speed', label: 'Speed', icon: 'activity', badge: <Suspense fallback={null}><SpeedCount staff={staff} /></Suspense> }
  const activity = item('/admin/activity', 'Activity', 'activity')
  const foot: NavItem[] = ownStore ? [{ href: '/console', label: `${ownStore} console`, icon: 'external' }] : []
  const groups = [
    { label: '', items: [today] },
    { label: 'Merchants', items: [merchants, trialsItem, offersItem, namesItem, apiItem] },
    { label: 'People', items: [partnersItem, staffItem] },
    { label: 'Money', items: [plans, billingItem, ...costsItems] },
    { label: 'Platform', items: [appsItem, ekcodeItem, themesItem, noticesItem, emailItem, infraItem, speedItem, activity] },
  ]
  return (
    <AppShell rail={railFrom((await cookies()).get('rail')?.value)} ink title="Frrata Admin" tag="STAFF" navLabel="Frrata Admin" groups={groups}
      tabs={[today, merchants, partnersItem]} more={[trialsItem, offersItem, namesItem, apiItem, staffItem, plans, billingItem, ...costsItems, appsItem, ekcodeItem, themesItem, noticesItem, emailItem, infraItem, speedItem, activity]} foot={foot} email={staff.email}>
      {/* Passkeys off from Admin › Staff (owner 2026-11-23, docs/mockups/2026-11-23-admin-passkeys-switch.html § Off):
          on every Admin page until an Admin turns them on; Support staff see it without the button. */}
      {rate && rate.kind !== 'fresh' && (rateFirst || (rateAfter && !pk.off)) && <RateBanner state={rate} admin={isMasterAdmin(staff.role)} />}
      {!rateFirst && pk.off && <Banner tone="warn" title={<span className="inline-flex items-center gap-2.5"><Icon name="key" className="size-4" />Passkeys are off</span>} action={isMasterAdmin(staff.role)
        ? <TurnPasskeysOn /> : undefined} />}
      {children}
    </AppShell>
  )
}
