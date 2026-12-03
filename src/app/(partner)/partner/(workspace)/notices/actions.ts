'use server'

import { z } from 'zod'
import { requirePartner } from '@/lib/auth/require-partner'
import { markPartnerNoticesRead } from '@/lib/db/partner-notices'
import { errName } from '@/lib/log'

// D·1 (docs/plans/2026-12-02-partner-notices.md): a partner member's own notices, never a tenant id or partner id
// taken from the client — the definer resolves the caller's own live membership.

const Ids = z.array(z.uuid()).max(100)

export async function markReadAction(ids: string[]): Promise<void> {
  const parsed = Ids.safeParse(ids)
  if (!parsed.success) return
  const auth = await requirePartner()
  if (!auth.ok) return
  try { await markPartnerNoticesRead(auth.userId, parsed.data) } catch (err) { console.error('[partner notices] read', errName(err)) }
}
