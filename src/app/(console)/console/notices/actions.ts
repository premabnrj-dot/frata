'use server'

import { revalidatePath } from 'next/cache'
import { rerender } from '@/lib/rerender'
import { z } from 'zod'
import { asMember } from '@/lib/auth/as-member'
import { requireMember } from '@/lib/auth/require-member'
import { CONSOLE_ROLES } from '@/domains/tenancy/roles'
import { brandWaitingDetail, markNoticesRead, setNoticePref } from '@/lib/queries/notices'
import { OPTIONAL_TYPES } from '@/domains/email/notices'
import { decidesBrand } from '@/domains/brand/who'
import { errName } from '@/lib/log'

// Notices (email plan E·1, task 9). The member is the session's, the shop requireMember's; a support visit reads but
// writes nothing (no read marks, no preferences: the reads belong to the shop's own people).

const Ids = z.array(z.uuid()).max(100)

export async function markNoticesReadAction(ids: string[]): Promise<void> {
  const parsed = Ids.safeParse(ids)
  if (!parsed.success) return
  try {
    const r = await asMember(CONSOLE_ROLES, { action: 'notices.read' }, async (tx, auth) => {
      if (auth.membership.supportSessionId) return false
      await markNoticesRead(tx, auth.membership.tenantId, auth.userId, parsed.data)
      return true
    })
    if (r.ok && r.value) rerender()
  } catch (err) { console.error('[notices] read', errName(err)) }
}

/** The needs-you popup's own content, read only once it is actually shown (D·1). A stale id (already decided since
 *  navCounts' check) comes back null; the popup then shows nothing rather than guess. */
export async function needsYouDetailAction(id: string): Promise<{ title: string; summary: string } | null> {
  const parsed = z.uuid().safeParse(id)
  if (!parsed.success) return null
  const auth = await requireMember(CONSOLE_ROLES)
  if (!auth.ok || !decidesBrand(auth.membership.role, auth.membership.supportSessionId)) return null
  try { return await brandWaitingDetail(auth.membership.tenantId, parsed.data) }
  catch (err) { console.error('[notices] needs-you detail', errName(err)); return null }
}

const Pref = z.object({ type: z.enum(OPTIONAL_TYPES), email: z.boolean() })

export async function setNoticePrefAction(input: { type: string; email: boolean }): Promise<{ ok: true } | { ok: false; error: string }> {
  // Required types (billing, security, Frrata acted) are not in OPTIONAL_TYPES: refused here, not only in the UI.
  const p = Pref.safeParse(input)
  if (!p.success) return { ok: false, error: 'That can’t be switched off.' }
  try {
    const r = await asMember(CONSOLE_ROLES, { action: 'notices.pref', detail: p.data }, async (tx, auth) => {
      if (auth.membership.supportSessionId) return 'A support visit can’t change someone’s notifications.'
      await setNoticePref(tx, auth.membership.tenantId, auth.userId, p.data.type, p.data.email)
      return null
    })
    if (!r.ok) return { ok: false, error: r.error }
    if (r.value) return { ok: false, error: r.value }
    revalidatePath('/console/settings/notifications')
    return { ok: true }
  } catch (err) {
    console.error('[notices] pref', errName(err))
    return { ok: false, error: 'We couldn’t save that. Nothing was changed.' }
  }
}
