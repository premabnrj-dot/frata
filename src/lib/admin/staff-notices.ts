import 'server-only'
import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { adminDb } from '@/lib/db/admin'
import { frrataEmail } from '@/domains/email/layouts'
import { isPartnerNotice, staffSecurityWords, type StaffNoticeKind } from '@/domains/email/staff-security'
import { EMAIL_NOTICES_FROM, SES_CONFIG_NOTICES, isEmailConfigured } from '@/lib/env'
import { CONSOLE_HOST } from '@/lib/public-env'
import { errName } from '@/lib/log'
import { sendEmail } from '@/lib/email/ses'

// =============================================================================
// FILE: src/lib/admin/staff-notices.ts — sends the staff security emails the passkey definers queued
// (drizzle/0109 staff_notices; staff passkeys spec § Design 5). Claimed and settled through definers that only
// frata_admin may call: these emails are how a takeover of Admin gets noticed, so the shops' role can neither read nor
// silence them (security re-review F2). A claim holds its rows 2 minutes, so the drain and the send right after a
// change never send one twice; 5 tries each; a throttled SES leaves the row for the next pass (every 5 minutes, and right after
// each passkey action). No notices sender configured: the rows wait, and Admin › Activity still shows every change.
// =============================================================================

type NoticeRow = { id: string; to_email: string; kind: StaffNoticeKind; about: string; by_email: string | null; detail: string | null }
const claim = async (limit: number): Promise<NoticeRow[]> => [...await adminDb().execute<NoticeRow>(sql`select * from app_staff_notices_claim(${limit})`)]
const settle = async (id: string, ok: boolean, error: string | null) => { await adminDb().execute(sql`select app_staff_notices_settle(${id}::uuid, ${ok}, ${error})`) }

export async function sendStaffNotices(limit = 20): Promise<number> {
  if (!EMAIL_NOTICES_FROM || !isEmailConfigured()) return 0
  const rows = await claim(limit)
  let sent = 0
  for (const r of rows) {
    const w = staffSecurityWords({ kind: r.kind, about: r.about, by: r.by_email, detail: r.detail })
    // The release's closed-request email goes to partner people too (detail 'partner'): their footer and tag.
    const partner = isPartnerNotice(r.kind) || (r.kind === 'passkey_request_closed' && r.detail === 'partner')
    const mail = frrataEmail({ preview: w.subject, heading: w.subject, message: w.body,
      // A request (passkeys, simpler P2b): the person, their owner and (an owner's) every master admin; its button opens
      // where the approver allows it. A closed request: the person, to ask again.
      // D·2 kinds (application_approved/declined, member_invited/removed) are named explicitly, never by the
      // kind-prefix guess below — that guess would otherwise hand an applicant an "Open Frrata Admin" button
      // (security review FIX BEFORE MERGE).
      button: r.kind === 'store_invite' ? { label: `Sign in to ${r.about}`.slice(0, 80), href: `https://${CONSOLE_HOST}/login` }
        : r.kind === 'store_partner_invite' ? { label: 'Open invitation', href: `https://${CONSOLE_HOST}/partner` }
        : r.kind === 'partner_request_made' ? { label: 'Review request', href: r.detail === 'owner' ? `https://${CONSOLE_HOST}/admin/partners?view=approved` : `https://${CONSOLE_HOST}/partner/team` }
        : r.kind === 'passkey_request_closed' ? { label: 'Sign in', href: `https://${CONSOLE_HOST}/choose` }
        : r.kind === 'application_approved' || r.kind === 'member_invited' ? { label: 'Sign in', href: `https://${CONSOLE_HOST}/partner` }
        : r.kind === 'application_declined' || r.kind === 'member_removed' ? null
        : partner ? { label: 'Open the partner workspace', href: `https://${CONSOLE_HOST}/partner` } : { label: 'Open Frrata Admin › Staff', href: `https://${CONSOLE_HOST}/admin/staff` },
      footer: r.kind === 'store_invite' || r.kind === 'store_partner_invite' ? 'Not expecting this? Ignore it. Nothing happens until you sign in and accept.'
        : r.kind === 'partner_request_made' ? 'Sent to the person, their partner owner and, for an owner, every master admin. Not expected? Stop the request.'
        : r.kind === 'passkey_request_closed' ? 'Not expecting this? Ignore it. Nothing changes until you sign in.'
        : r.kind === 'application_approved' || r.kind === 'application_declined' ? 'You’re receiving this because you applied to become a Frrata partner.'
        : r.kind === 'member_invited' ? `You’re receiving this because ${r.about} invited you to Frrata.`
        : r.kind === 'member_removed' ? `You’re receiving this because you were a member of ${r.about} on Frrata.`
        : partner ? 'Sent to you and your partner owner. Not expected? Tell your partner owner or Frrata now.'
        : 'Security emails about Frrata staff always reach every master admin. Not expected? Check Frrata Admin › Staff now.' })
    const s = await sendEmail({ from: EMAIL_NOTICES_FROM, to: r.to_email, replyTo: null, subject: w.subject.slice(0, 150), html: mail.html, text: mail.text,
      configurationSet: SES_CONFIG_NOTICES, tenant: 'frrata', messageId: randomUUID(), tenantTag: partner ? 'partner' : 'staff' }, new Date())
      .catch((e) => { console.error('[staff-notices] send', errName(e)); return { ok: false as const, retry: true, code: 'network' } })
    await settle(r.id, s.ok, s.ok ? null : s.code)
    if (s.ok) sent++
  }
  return sent
}
