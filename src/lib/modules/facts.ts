import 'server-only'
import { cache } from 'react'
import { eq, isNull, sql } from 'drizzle-orm'
import type { Tx } from '@/lib/db'
import { currentPlan } from '@/domains/plans/entitlements'
import { modulePauses, tenantAddons, tenantModules } from '@/lib/db/schema-modules'
import { plans as planRows, planVersions, tenantPlans } from '@/lib/db/schema'
import { switchFacts, type ModuleAccess, type ModuleFacts } from '@/domains/modules/access'
import { isModuleKey, type ModuleKey } from '@/domains/modules/registry'

// =============================================================================
// FILE: src/lib/modules/facts.ts — a shop's module facts inside a caller's transaction, and the one entry per
// shop per request that every reader shares (moved out of modules.ts, speed plan 1·7b, so the console's shell read
// (consoleShell, src/lib/queries/shell.ts) can fill it without importing modules.ts, which imports billing). Inside a caller's
// transaction only: it opens none (the reads go through src/lib/queries, which do).
// =============================================================================

export type ShopModules = { facts: ModuleFacts; access: Record<ModuleKey, ModuleAccess> }

/** The facts, read in a transaction already set to this shop (an action's own, or withTenant's). */
export async function readFactsIn(tx: Tx, tenantId: string, now: Date): Promise<ModuleFacts> {
  // Four reads in the one transaction (speed review DZ7 M2: this now runs on the checkout path).
  const [plans, addons, switches, pauses] = await Promise.all([
    tx.select({ features: planVersions.features, code: planRows.code, startsAt: tenantPlans.startsAt }).from(tenantPlans)
      .innerJoin(planVersions, eq(planVersions.id, tenantPlans.planVersionId)).innerJoin(planRows, eq(planRows.id, planVersions.planId))
      .where(eq(tenantPlans.tenantId, tenantId)),
    tx.select({ module: tenantAddons.module, startsAt: tenantAddons.startsAt, endsAt: tenantAddons.endsAt, trialEndsAt: tenantAddons.trialEndsAt, byShop: tenantAddons.byShop })
      .from(tenantAddons).where(eq(tenantAddons.tenantId, tenantId)),
    // One row per module the store ever switched: open, or touched and closed (spec 2026-11-16, review M2).
    tx.select({ module: tenantModules.module, open: sql<boolean>`bool_or(${tenantModules.disabledAt} is null)` }).from(tenantModules)
      .where(eq(tenantModules.tenantId, tenantId)).groupBy(tenantModules.module),
    tx.select({ module: modulePauses.module }).from(modulePauses).where(isNull(modulePauses.resumedAt)),
  ])
  const plan = currentPlan(plans, now)
  return {
    planCode: plan?.code ?? null,
    planFeatures: plan?.features ?? [],
    addons: addons.filter((a) => isModuleKey(a.module)).map((a) => ({ ...a, module: a.module as ModuleKey })),
    ...switchFacts(switches),
    paused: pauses.map((p) => p.module).filter(isModuleKey),
  }
}

/**
 * ONE ENTRY PER SHOP PER REQUEST (speed review F10). React `cache` keys on every argument, and each caller passed its own
 * `new Date().toISOString()`, so the layout and the page never shared a read. The entry is keyed by the shop alone; the
 * first reader's clock is the request's. Outside a render (an action, a route, the outbox) `cache` keeps nothing, and
 * each call reads afresh, as before.
 */
const perRequest = cache(() => new Map<string, Promise<ShopModules>>())
export const heldModules = (tenantId: string): Promise<ShopModules> | undefined => perRequest().get(tenantId)
export function holdModules(tenantId: string, p: Promise<ShopModules>): Promise<ShopModules> {
  perRequest().set(tenantId, p)
  return p
}
