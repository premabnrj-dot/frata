import 'server-only'
import type { Membership } from '@/lib/db/platform'
import { withTenant } from '@/lib/db/tenant'
import { shopPauseIn } from '@/lib/billing/trial-facts'
import { consoleShell, managesShop } from './shell'

// Trials TR1·9. The pause window's reads live in src/lib/billing/trial-facts.ts (inside a caller's transaction),
// re-exported here for the storefront, checkout and billing callers that import them from this file.
export { shopPauseIn, trialFactsIn, type TrialRead } from '@/lib/billing/trial-facts'
export { pausedAt } from '@/domains/plans/pause'

/** The pause window for the console's banner: owners and admins only, from the shell's one read per request
 *  (shop_trials read once a request, not once for the trial and again for the pause; speed plan 1·7b). If the shell's
 *  read failed, the pause reads its own, as before: one failure never takes the banner with it. */
export async function shopPauseFor(m: Pick<Membership, 'tenantId' | 'role'>) {
  if (!managesShop(m.role)) return null
  const shell = await consoleShell(m.tenantId, true).catch(() => null)
  return shell ? shell.pause : withTenant(m.tenantId, (tx) => shopPauseIn(tx, m.tenantId))
}
