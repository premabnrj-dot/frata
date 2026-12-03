import { railFrom } from '@/components/shell/rail'
import { shopBrand } from '@/lib/queries/brand'
import type { Metadata } from 'next'
import Link from 'next/link'
import { cookies } from 'next/headers'
import { Suspense } from 'react'
import { SupportBanner } from '@/components/nav/support-banner'
import { AppShell } from '@/components/shell/app-shell'
import { NavPill, type NavGroup, type NavItem } from '@/components/shell/nav'
import { button } from '@/components/ui/button'
import { Panel } from '@/components/ui/panel'
import { requireMember } from '@/lib/auth/require-member'
import { accessOf, signedInUser } from '@/lib/auth/session'
import { BillingBanner } from './_components/billing-banner'
import { DomainBanner } from './_components/domain-banner'
import { navCounts } from '@/lib/queries/orders'
import { supportVisit } from '@/lib/queries/support'
import { TenantCheck } from '@/components/shell/tenant-check'
import type { Place } from '@/components/shell/app-shell'
import { BuildingBanner } from '@/components/nav/building-banner'
import { partnerClient } from '@/lib/db/partners'
import { requirePartner } from '@/lib/auth/require-partner'
import { clientStage } from '@/domains/partners/stage'
import { MODULE_KEYS, MODULES } from '@/domains/modules/registry'
import { consoleShell, managesShop } from '@/lib/queries/shell'
import { shopModules } from '@/lib/queries/modules'
import { MODULE_ICON } from '@/components/modules/icons'
import { BUILDER_LABEL, CONSOLE_ROLES, ROLE_LABEL } from '@/domains/tenancy/roles'
import { partnerCan } from '@/domains/partners/team'
import { requireCapability } from '@/lib/auth/require-capability'
import { BuilderShell } from './_builder/shell'
import { decidesBrand } from '@/domains/brand/who'
import { NeedsYouMount } from './needs-you-mount'

export const dynamic = 'force-dynamic'

/** Tab titles "Orders · Kesar Studio" (rule 11): each page sets a plain title. */
export async function generateMetadata(): Promise<Metadata> {
  const cap = await requireCapability('console.open')
  const shop = !cap.ok ? 'Frrata' : cap.kind === 'builder' ? cap.store.tenantName : cap.auth.membership.tenantName
  return { title: { template: `%s · ${shop}`, default: shop } }
}

/** The nav's counts (U·2a; email E·1): orders to confirm and unread notices, from ONE cached read (navCounts),
 *  streamed so the shell never waits; no pill on failure. */
async function NavCount({ tenantId, userId, role, which }: { tenantId: string; userId: string; role: string; which: 'toConfirm' | 'unread' | 'address' }) {
  const c = await navCounts(tenantId, userId, role).catch((err) => { console.error('[nav count]', err instanceof Error ? err.name : err); return null })
  if (which === 'address') return c?.address ?? null
  const n = c?.[which] ?? 0
  return which === 'toConfirm' ? <NavPill n={n} label="to confirm" /> : <NavPill n={n} label="unread notices" max={9} />
}

/** The needs-you popup's gate (D·1): the same cached navCounts read, so this adds no statement of its own. Never
 *  during a support visit — a visit only ever previews. */
async function NeedsYouGate({ tenantId, userId, role }: { tenantId: string; userId: string; role: string }) {
  const c = await navCounts(tenantId, userId, role).catch(() => null)
  if (!c?.needsYou) return null
  return <NeedsYouMount id={c.needsYou.id} kind={c.needsYou.kind} />
}

/**
 * The shell, and the refusal panel. A refusal renders a panel rather than
 * redirecting: redirecting from a layout breaks the App Router (frata-gotchas).
 * ⚠️ This check does NOT protect the pages under it — they render in parallel.
 * Every page calls requireMember itself.
 */
const accountantRole = (role: string) => role === 'accountant'

export default async function ConsoleLayout({ children }: { children: React.ReactNode }) {
  // console.open (T1c): a partner's Builder gets its own shell (Products, Collections, Preview store) and nothing here
  // below is read for it. Everyone else as before: the accountant sees GST only; every page still checks its own roles.
  const cap = await requireCapability('console.open')
  if (cap.ok && cap.kind === 'builder') {
    return <BuilderShell nav={cap.nav} email={cap.email} rail={railFrom((await cookies()).get('rail')?.value)}>{children}</BuilderShell>
  }
  const auth = await requireMember(CONSOLE_ROLES)
  if (!auth.ok && auth.reason === 'not_configured') {
    return (
      <main data-shell data-neel="" className="p-6">
        <Panel title={auth.message}>
          Set the Supabase and database variables listed in <code>.env.example</code> in Vercel, then redeploy.
        </Panel>
      </main>
    )
  }
  // A partner person whose stores open only after a passkey check on this session (T1b): send them to the check, which
  // lives in the workspace (passkey prompts stay off console pages: the look preview frames merchant content here).
  if (!auth.ok && auth.reason === 'no_access') {
    const user = await signedInUser()
    const held = user ? (await accessOf(user.id).catch(() => null))?.partnerHeld.length ?? 0 : 0
    if (held > 0) {
      return (
        <main data-shell data-neel="" className="p-6">
          <Panel title="Confirm it’s you in the partner workspace" action={<a href="/partner" className={button()}>Open partner workspace</a>} />
        </main>
      )
    }
  }
  if (!auth.ok) {
    return (
      <main data-shell data-neel="" className="p-6">
        <Panel title={auth.reason === 'signed_out' ? 'Sign in to continue' : 'No store on this account'}
          action={auth.reason === 'no_access'
            ? <div className="flex flex-wrap justify-center gap-2"><Link href="/start" className={button()}>Start your store</Link><Link href="/login" className={button({ variant: 'secondary' })}>Sign in with another email</Link></div>
            : <Link href="/login" className={button({ variant: 'secondary' })}>Sign in</Link>}>
          {auth.reason === 'no_access' && 'This email has no store yet. Start one, or ask a store’s owner to invite you.'}
        </Panel>
      </main>
    )
  }
  const now = new Date()
  const { tenantId, tenantName, supportSessionId, role } = auth.membership
  const visit = supportSessionId ? await supportVisit(tenantId, supportSessionId) : null
  // A partner in a store with no owner yet: the building banner and Hand over (approved mockup screen 7).
  const logged = <T,>(fallback: T) => (err: unknown) => { console.error('[console layout] partner', err instanceof Error ? err.name : err); return fallback }
  // A partner row opens only with a live partner check (T1b), so requirePartner answers ok here; its caller carries the
  // session and step-up every workspace definer re-checks.
  const partnerAuth = role === 'partner' ? await requirePartner().catch(logged(null)) : null
  const partner = partnerAuth?.ok ? partnerAuth.partner : null
  // This store's row only (speed review F16), the store from the membership above, never from the address.
  const client = partnerAuth?.ok ? await partnerClient(partnerAuth, tenantId).catch(logged(undefined)) : undefined
  // The stage is clientStage's, the one home (src/domains/partners/stage.ts): the banner shows while there is no owner.
  const stage = client ? clientStage({ removedAt: client.removedAt, openInviteExpiresAt: client.inviteExpiresAt, hasOwner: client.hasOwner, firstOpenedAt: client.firstOpenedAt }, now) : null
  // Hand over is the owner's (PARTNER_CAN.handOver): a lead builds the store and sees no banner.
  const building = client && partner && partnerCan(partner.memberRole, 'handOver') && (stage === 'building' || stage === 'invited') ? client : null
  const places: Place[] = [
    ...(partner?.approvedAt ? [{ href: '/partner', name: 'Partner workspace', role: '', current: false }] : []),
    ...auth.all.filter((m) => !m.supportSessionId).map((m) => ({ href: '/console', name: m.tenantName, role: ROLE_LABEL[m.role], current: m.tenantId === tenantId, tenantId: m.tenantId })),
    ...auth.builds.map((b) => ({ href: '/console', name: b.tenantName, role: BUILDER_LABEL, current: false, tenantId: b.tenantId })),
  ]
  const pill = <Suspense fallback={null}><NavCount tenantId={tenantId} userId={auth.userId} role={auth.membership.role} which="toConfirm" /></Suspense>
  const bell = <Suspense fallback={null}><NavCount tenantId={tenantId} userId={auth.userId} role={auth.membership.role} which="unread" /></Suspense>
  const address = <Suspense fallback={null}><NavCount tenantId={tenantId} userId={auth.userId} role={auth.membership.role} which="address" /></Suspense>
  const rail = railFrom((await cookies()).get('rail')?.value)
  const home: NavItem = { href: '/console', label: 'Home', icon: 'home', exact: true }
  const orders: NavItem = { href: '/console/orders', label: 'Orders', icon: 'orders', badge: pill }
  // Customers CM·1: everyone with a placed order (shop.work, as Orders; the accountant's console is GST alone).
  const customers: NavItem = { href: '/console/customers', label: 'Customers', icon: 'staff' }
  const products: NavItem = { href: '/console/products', label: 'Products', icon: 'products' }
  const collections: NavItem = { href: '/console/collections', label: 'Collections', icon: 'collections' }
  const settings: NavItem = { href: '/console/settings', label: 'Settings', icon: 'settings' }
  const offers: NavItem = { href: '/console/offers', label: 'Offers', icon: 'offers' }
  // Started together (speed review M2): the brand (Brand or Look in the menu) and the store's apps.
  const brand$ = accountantRole(role) ? Promise.resolve(false) : shopBrand(tenantId).then((b) => !!b, () => false)
  // The shell's one transaction a request (speed plan 1·7b): the store's apps and, for owners and admins, what the
  // banners below read (the trial, the pause, a failing main domain). A page's own shopModules shares it.
  // Started before shopModules so the apps come from the shell's read (handed over as soon as they are read).
  consoleShell(tenantId, managesShop(role)).catch(() => undefined)
  const mods$ = shopModules(tenantId).catch((err: unknown) => { console.error('[console layout] apps', err instanceof Error ? err.name : err); return null })
  // One-address P1 (owner call 1): a code-site store has Brand in Look's place; a theme shop keeps Look (O19). The brand
  // loader is the store's cached `settings` read (no extra statement on a warm cache); a failure keeps Look.
  const look: NavItem = (await brand$) ? { href: '/console/brand', label: 'Brand', icon: 'look' } : { href: '/console/look', label: 'Look', icon: 'look' }
  // V1 content: what the store says (bars, menus, pages, FAQ, Contact line), saved live; every member reads it.
  const content: NavItem = { href: '/console/content', label: 'Content', icon: 'policy' }
  // The shop's apps in use, under Apps (those with a page of their own); shopModules is per-request cached, and a
  // failure only leaves Apps without its list.
  const mods = await mods$
  const inUse: NavItem[] = mods ? MODULE_KEYS.flatMap((k) => {
    const page = MODULES[k].setup
    return page && mods.access[k].on && mods.access[k].usable ? [{ href: page, label: MODULES[k].name, icon: MODULE_ICON[k] }] : []
  }) : []
  const apps: NavItem = { href: '/console/apps', label: 'Apps', icon: 'apps', children: inUse }
  const analytics: NavItem = { href: '/console/analytics', label: 'Analytics', icon: 'profit' }
  const activity: NavItem = { href: '/console/activity', label: 'Activity', icon: 'activity' }
  const noticesItem: NavItem = { href: '/console/notices', label: 'Notices', icon: 'bell', badge: bell }
  const search: NavItem = { href: '/console/search', label: 'Search and sharing', icon: 'search' }
  const gst: NavItem = { href: '/console/apps/gst', label: 'GST', icon: 'tax' }
  // GST is a module (Growth and Scale, switched on in Apps): owners and admins open it from Apps (its card leads to its
  // page), so the layout reads nothing more per page. The accountant's console is GST alone.
  const accountant = accountantRole(role)
  const groups: NavGroup[] = accountant ? [{ label: 'Taxes', items: [gst] }]
    : [{ label: 'Today', items: [home, orders, customers, noticesItem, analytics] }, { label: 'Catalogue', items: [products, collections] }, { label: 'Store', items: [offers, content, look, search, apps, settings, activity] }]
  const foot: NavItem[] = [{ href: '/console/preview', label: 'Preview store', icon: 'external' }]
  if (auth.staffRole !== null && !supportSessionId) foot.push({ href: '/admin', label: 'Frrata Admin', icon: 'admin' })
  return (
    <AppShell title={tenantName} navLabel="Console" groups={groups} tabs={accountant ? [gst] : [home, orders, products]} more={accountant ? [] : [customers, noticesItem, analytics, collections, offers, content, look, search, apps, settings, activity]} foot={accountant ? [] : foot}
      email={auth.email} tenantId={tenantId} places={places} subtitle={address} rail={rail}
      banner={visit ? <SupportBanner storeName={tenantName} visit={visit} now={now} />
        : building ? <BuildingBanner shop={tenantName} tenantId={tenantId} inviteEmail={building.inviteEmail} /> : undefined}>
      {/* Anyone who can be in two places checks which shop each page is for (tenancy audit 2026-11-07). */}
      <TenantCheck tenantId={tenantId} staff={auth.staffRole !== null || places.length > 1} />
      {/* Billing B3: a failed payment to Frrata, for owners and admins (never on a support visit, never a block). */}
      {!supportSessionId && (role === 'owner' || role === 'admin') && <Suspense fallback={null}><BillingBanner membership={auth.membership} /></Suspense>}
      {/* Own domains: a main domain failing for 24 h (design rule 76). */}
      {!supportSessionId && (role === 'owner' || role === 'admin') && <Suspense fallback={null}><DomainBanner membership={auth.membership} /></Suspense>}
      {/* The needs-you popup (D·1): a partner's waiting brand or checkout change, for whoever may decide it. */}
      {decidesBrand(role, supportSessionId) && <Suspense fallback={null}><NeedsYouGate tenantId={tenantId} userId={auth.userId} role={role} /></Suspense>}
      {children}
    </AppShell>
  )
}
