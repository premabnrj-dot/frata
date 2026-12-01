import 'server-only'
import { and, asc, eq, gte, isNotNull, sql } from 'drizzle-orm'
import { autopayStoppedPause, FEE_EXPOSURE_PAISE, pauseWindow } from '@/domains/plans/trial'
import type { Tx } from '@/lib/db'
import { billingAccounts, frrataInvoices } from '@/lib/db/schema-billing'
import { shopTrials } from '@/lib/db/schema-trials'

// The trial's facts and its pause window, read inside a caller's transaction (it opens none). Moved from
// src/lib/queries/trial-pause.ts (speed plan 1·7b) so the console's shell read (consoleShell, src/lib/queries/shell.ts) takes them
// without an import cycle; trial-pause.ts re-exports them.

/**
 * Trials TR1·9: when a shop is paused for no autopay after its trial, or 7 days after autopay stopped (any shop) (no NEW orders; orders already placed carry on).
 * The one read of the rule (pauseWindow, src/domains/plans/trial.ts): the cached shop read carries only this window
 * (no amounts, ADR-0003) and checkout checks it again inside the order transaction. Null: never paused.
 * `read`: the trial facts when the caller already has them (the shell read takes shop_trials once).
 */
export async function shopPauseIn(tx: Tx, tenantId: string, read?: TrialRead | null): Promise<{ from: Date; to: Date | null } | null> {
  const f = read === undefined ? await trialFactsIn(tx, tenantId) : read
  if (f) return pauseWindow(f.facts, f.mandateAt, f.revokedAt, f.exposedAt)
  // No trial: paused only when autopay stopped, 7 days on (owner, 2026-11-08: as a trial shop).
  const [a] = await tx.select({ revokedAt: billingAccounts.mandateRevokedAt }).from(billingAccounts).where(eq(billingAccounts.tenantId, tenantId))
  return autopayStoppedPause(a?.revokedAt ?? null)
}

export type TrialRead = NonNullable<Awaited<ReturnType<typeof trialFactsIn>>>

/**
 * A shop's trial facts, its autopay, and when its trial fees passed ₹2,000 before GST without autopay (owner,
 * 2026-11-08: the grace then starts early). Exposure: the unpaid, issued (non-test) invoices since sign-up, summed in
 * issue order; the moment is the issue of the one that crossed the line. Null: no trial.
 */
export async function trialFactsIn(tx: Tx, tenantId: string) {
  const [t] = await tx.select({ days: shopTrials.days, openWindowDays: shopTrials.openWindowDays, signedUpAt: shopTrials.signedUpAt, startedAt: shopTrials.startedAt, extendedAt: shopTrials.extendedAt, endedAt: shopTrials.endedAt })
    .from(shopTrials).where(eq(shopTrials.tenantId, tenantId))
  if (!t) return null
  const [[a], unpaid] = await Promise.all([
    tx.select({ mandateAt: billingAccounts.mandateAt, revokedAt: billingAccounts.mandateRevokedAt }).from(billingAccounts).where(eq(billingAccounts.tenantId, tenantId)),
    tx.select({ issuedAt: frrataInvoices.issuedAt, taxable: frrataInvoices.taxable }).from(frrataInvoices)
      .where(and(eq(frrataInvoices.tenantId, tenantId), isNotNull(frrataInvoices.number), eq(frrataInvoices.testMode, false), gte(frrataInvoices.issuedAt, t.signedUpAt),
        sql`${frrataInvoices.total} > coalesce((select sum(p.amount) from frrata_payments p where p.invoice_id = "frrata_invoices"."id" and p.captured_at is not null), 0)`))
      .orderBy(asc(frrataInvoices.issuedAt)),
  ])
  let sum = 0, exposedAt: Date | null = null
  for (const i of unpaid) { sum += Number(i.taxable); if (sum > FEE_EXPOSURE_PAISE && i.issuedAt) { exposedAt = i.issuedAt; break } }
  return { facts: t, mandateAt: a?.mandateAt ?? null, revokedAt: a?.revokedAt ?? null, exposedAt }
}
