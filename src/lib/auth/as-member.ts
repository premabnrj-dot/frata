import 'server-only'
import { auditEvents, type MemberRole } from '@/lib/db/schema'
import { withTenant } from '@/lib/db/tenant'
import type { Tx } from '@/lib/db'
import { requireMember, type MemberResult } from './require-member'

// =============================================================================
// FILE: src/lib/auth/as-member.ts
//
// EVERY CONSOLE WRITE GOES THROUGH HERE (check:actions). It checks the member,
// opens the tenant transaction, runs the work, and — when the person is Frrata
// support on a visit — writes the audit row in the SAME transaction, so a
// support change can never land without its record (owner call 2, ADR-0007).
//
// A WHOLE FORM NAMES THE STORE IT WAS DRAWN FOR (speed plan 1·2, security review 2026-11-29 M3): a page the browser
// kept (staleTimes) can belong to another store, or to a support visit that ended, while the cookie now picks another.
// Such a save sends `store` (its page's tenant: a prop drawn by the page, or the shell's data-tenant through `drawnStore()`
// in src/lib/drawn-store.ts); a mismatch is refused before anything is read or written, and so is an empty one. It never
// chooses the store: that is still requireMember's. Every whole-form save takes `store` first (check:actions WHOLE_FORMS).
// =============================================================================

type Ok = Extract<MemberResult, { ok: true }>
type Audit = { action: string; target?: string; detail?: object }

export const OTHER_STORE = 'This page is for another store. Reload it and try again.'

/** True when a form named a store and it is not the one this request acts in (an empty name counts: a page with no
 *  shell). A write that names none (a record action by id) is not checked here. */
export const otherStore = (store: unknown, tenantId: string) => store !== undefined && store !== tenantId

export async function asMember<T>(
  allowed: readonly MemberRole[],
  /** A support visit's audit row; or, for work on several records in one transaction (a bulk action), the rows for
   *  what was done, from the result: one per record, as if each had been its own action. */
  what: (Audit & { store?: unknown }) | { rows: (value: T) => Audit[]; store?: unknown },
  work: (tx: Tx, auth: Ok) => Promise<T>,
): Promise<{ ok: true; value: T; tenantId: string } | { ok: false; error: string }> {
  const auth = await requireMember(allowed)
  if (!auth.ok) return { ok: false, error: auth.message }
  if (otherStore(what.store, auth.membership.tenantId)) return { ok: false, error: OTHER_STORE }
  const value = await withTenant(auth.membership.tenantId, async (tx) => {
    const result = await work(tx, auth)
    if (auth.membership.supportSessionId) {
      const rows: Audit[] = 'rows' in what ? what.rows(result) : [what]
      if (rows.length) {
        await tx.insert(auditEvents).values(rows.map((r) => ({
          tenantId: auth.membership.tenantId,
          actorUserId: auth.userId,
          actorEmail: auth.email,
          actorKind: 'support' as const,
          supportSessionId: auth.membership.supportSessionId,
          action: r.action,
          target: r.target ?? null,
          detail: r.detail ?? null,
        })))
      }
    }
    return result
  })
  // The tenant, for work that must follow the commit (refreshShop): never taken from anywhere else.
  return { ok: true, value, tenantId: auth.membership.tenantId }
}
