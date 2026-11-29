import 'server-only'
import type { Membership } from '@/lib/db/platform'
import { cache } from 'react'
import { and, eq, isNotNull, isNull } from 'drizzle-orm'
import { moduleAccess } from '@/domains/modules/access'
import { bannerDue } from '@/domains/addresses/domain-state'
import { CAN_MANAGE } from '@/domains/tenancy/roles'
import { tenants } from '@/lib/db/schema'
import { shopDomains } from '@/lib/db/schema-addresses'
import { withTenant } from '@/lib/db/tenant'
import { shopHost } from '@/lib/public-env'
import { heldModules, holdModules, readFactsIn, type ShopModules } from '@/lib/modules/facts'
import { shopPauseIn, trialFactsIn, type TrialRead } from '@/lib/billing/trial-facts'


// Trials TR1·9. The pause window's reads live in src/lib/billing/trial-facts.ts (inside a caller's transaction),
// re-exported here for the storefront, checkout and billing callers that import them from this file.
export { shopPauseIn, trialFactsIn, type TrialRead } from '@/lib/billing/trial-facts'
export { pausedAt } from '@/domains/plans/pause'

// =============================================================================
// THE CONSOLE SHELL'S READ (in this file since the pause is its main reader) — WHAT THE CONSOLE'S SHELL READS ON EVERY PAGE, IN ONE TRANSACTION (speed plan 1·7b).
//
// The layout opened six tenant transactions on every page: the shop's modules (the nav's Apps), the billing banner,
// the trial, the pause (shop_trials again) and the failing main domain, beside the nav counts. The shop's modules and,
// for owners and admins, the trial facts, the pause and a failing main domain are now one read, once a request
// (keyed by the shop and whether the member manages it: plain values, never an object, speed rule P7). Each banner's
// reader (shopPauseFor, shopTrial, failingMainFor) takes its part; the billing banner's money reads stay in billing.ts.
//
// The shop's modules go into the request's one entry (src/lib/modules/facts.ts): a page that asks shopModules after the shell
// shares this read, and a shell read after a page's shopModules skips the four module reads and hands back the page's
// entry, never awaited inside its own transaction (no second connection waited on in a transaction, speed rule P4).
// =============================================================================

export type FailingMain = { host: string; since: Date; nameHost: string }
export type ShellFacts = {
  /** The request's one module read (a failure there fails only this, never the banners). */
  modules: Promise<ShopModules>
  /** Owners and admins only (null for every other role, and when the shop has no trial). */
  trial: TrialRead | null
  pause: { from: Date; to: Date | null } | null
  /** The main own domain failing its checks for 24 h (design rule 76); owners and admins only. */
  failing: (now: Date) => FailingMain | null
}

/** The member's role decides the key: `consoleShell(tenantId, managesShop(role))`. */
export const managesShop = (role: string) => (CAN_MANAGE as readonly string[]).includes(role)

export const consoleShell = cache(async (tenantId: string, manages: boolean): Promise<ShellFacts> => {
  const now = new Date()
  const held = heldModules(tenantId)
  // The nav needs the modules first: handed over as soon as they are read, before the trial's reads run.
  let factsRead!: (f: ShopModules) => void
  const mine = new Promise<ShopModules>((ok) => { factsRead = ok })
  const read = withTenant(tenantId, async (tx) => {
    if (!held) { const f = await readFactsIn(tx, tenantId, now); factsRead({ facts: f, access: moduleAccess(f, now) }) }
    if (!manages) return { trial: null, pause: null, failing: null }
    const trial = await trialFactsIn(tx, tenantId)
    const [pause, [failing]] = await Promise.all([
      shopPauseIn(tx, tenantId, trial),
      tx.select({ host: shopDomains.host, since: shopDomains.failingSince, slug: tenants.slug }).from(shopDomains)
        .innerJoin(tenants, eq(tenants.id, shopDomains.tenantId))
        .where(and(eq(shopDomains.tenantId, tenantId), isNotNull(shopDomains.mainAt), isNull(shopDomains.removedAt), isNotNull(shopDomains.failingSince))).limit(1),
    ])
    return { trial, pause, failing: failing ?? null }
  })
  // A failed read before the facts fails the modules too.
  const modules = held ?? holdModules(tenantId, Promise.race([mine, read.then(() => mine)]))
  modules.catch(() => undefined) // awaited by whoever needs it; never an unhandled rejection here
  const r = await read
  const f = r.failing
  return {
    modules, trial: r.trial, pause: r.pause,
    failing: (at) => f?.since && bannerDue(f.since, at) ? { host: f.host, since: f.since, nameHost: shopHost(f.slug) } : null,
  }
})

/** The pause window for the console's banner: owners and admins only, from the shell's one read per request
 *  (shop_trials is read once a request, not once for the trial and again for the pause; speed plan 1·7b). */
export async function shopPauseFor(m: Pick<Membership, 'tenantId' | 'role'>) {
  if (!managesShop(m.role)) return null
  return (await consoleShell(m.tenantId, true)).pause
}
