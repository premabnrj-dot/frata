'use server'

// =============================================================================
// FILE: src/app/(admin)/admin/sign-out/actions.ts — Sign out (the shell's account block,
// Console and Admin). It lives under Admin because ending a support visit needs
// src/lib/admin, which only Admin code may import (check:tenant, ADR-0007); the
// Console's banner imports Admin's end-visit action the same way.
//
// Who may call it: anyone signed in (requireUser). It ends a live Frrata support
// visit first, so a staffer who signs out never leaves one open (ADR-0007; the
// visit's audit row records the end), then clears the shop choice cookie and
// the Supabase session. On a session that is already dead (signed out elsewhere,
// revoked, banned: speed plan 1·3, security review LOW3) it still does the same
// by the step-up cookies alone: app_staff_signout_v2 ends the visit. A sign-out that cannot reach Supabase still clears the
// cookies here; the browser's session cookie is removed by signOut's own
// cookie handling.
// =============================================================================
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { endSupport } from '@/lib/admin/support'
import { requireUser } from '@/lib/auth/require-user'
import { ANY_STAFF, requireStaff } from '@/lib/auth/require-staff'
import { TENANT_COOKIE } from '@/lib/auth/require-member'
import { createServerSupabase } from '@/lib/supabase/server'
import { endStaffStepup } from '@/lib/db/platform'
import { staffCookieName, staffCookieSecure, tokenHash } from '@/lib/auth/staff-cookie'
import { partnerCookieName, partnerCookieOptions } from '@/lib/auth/partner-cookie'
import { endPartnerStepup } from '@/lib/db/partner-passkeys'

/** `to=partner` (a hidden field in the partner workspace and its sign-in screens): land on the partner sign-in. */
export async function signOutAction(form?: FormData) {
  const landing = form?.get('to') === 'partner' ? '/partner/sign-in' : '/login'
  const user = await requireUser()
  // Nothing below may stop the sign-out: a database error is logged (its name only) and the sign-out goes on.
  const staff = user.ok ? await requireStaff(ANY_STAFF).catch(() => null) : null
  const jar = await cookies()
  // Ending the visit is tried twice: a visit left open would show in the merchant's activity as longer than it was.
  // Also without a passkey check on this session (an expired step-up): ending access never needs it (security L3).
  const who = staff?.ok ? staff : staff && staff.reason === 'needs_passkey' ? staff.identity : null
  if (who) {
    const end = () => endSupport(who, new Date(), { by: 'sign-out' })
    await end().catch(() => end()).catch((err) => console.error('[sign-out] end support', err instanceof Error ? err.name : err))
  }
  // The staff passkey step-up ends with the sign-out (after the visit is ended, which needs it), its row first.
  const stepup = jar.get(staffCookieName())?.value
  if (stepup) await endStaffStepup(tokenHash(stepup)).catch((err) => console.error('[sign-out] step-up', err instanceof Error ? err.name : err))
  // Cleared with the same flags it was set with: a browser ignores a bare delete of a __Host- cookie (security re-review F1).
  jar.set(staffCookieName(), '', { path: '/', secure: staffCookieSecure(), httpOnly: true, sameSite: 'strict', maxAge: 0 })
  // The partner check too (T1b), the same way.
  const partnerStepup = jar.get(partnerCookieName())?.value
  if (partnerStepup) await endPartnerStepup(tokenHash(partnerStepup)).catch((err) => console.error('[sign-out] partner step-up', err instanceof Error ? err.name : err))
  jar.set(partnerCookieName(), '', partnerCookieOptions(0))
  jar.delete(TENANT_COOKIE)
  // This device only: signing out of a shared shop phone must not sign the person out everywhere.
  await (await createServerSupabase()).auth.signOut({ scope: 'local' }).catch((err) => console.error('[sign-out]', err instanceof Error ? err.name : err))
  redirect(landing)
}
