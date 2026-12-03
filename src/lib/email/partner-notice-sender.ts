import 'server-only'
import { randomUUID } from 'node:crypto'
import { partnerNoticeMail as mailWords } from '@/domains/email/partner-notices'
import { frrataEmail } from '@/domains/email/layouts'
import { partnerNoticeMail as mailQueue } from '@/lib/db/partner-notices'
import { sendEmail } from '@/lib/email/ses'
import { EMAIL_NOTICES_FROM, SES_CONFIG_NOTICES, isEmailConfigured } from '@/lib/env'
import { CONSOLE_HOST } from '@/lib/public-env'
import { errName } from '@/lib/log'

// =============================================================================
// FILE: src/lib/email/partner-notice-sender.ts — THE PARTNER NOTICE EMAIL'S DRAIN (D·1, docs/plans/2026-12-02-partner-notices.md
// task 5). Mirrors src/lib/db/partner-credits.ts's sendCreditEmails loop: claim a small batch, never the same
// notice twice a run, mail it, mark done. One row, one recipient — no owners/leads fan-out to build here (that
// already happened at write time: a budget raise writes one row per recipient).
// =============================================================================

/** Drained by the existing credits cron's cadence (no new route, no new check:actions entry): the five partner
 *  events are far below order volume, so a second hourly pass costs nothing. */
export async function sendPartnerNoticeEmails(now: Date, live: () => boolean): Promise<number> {
  if (!EMAIL_NOTICES_FROM || !isEmailConfigured()) return 0
  let sent = 0
  const seen = new Set<string>()
  for (;;) {
    const batch = (await mailQueue.claim(30, [...seen])).filter((n) => !seen.has(n.id))
    if (!batch.length) break
    for (const n of batch) {
      seen.add(n.id)
      if (!live()) return sent
      let ok = n.email !== null, code: string | null = n.email ? null : 'no_recipient'
      if (n.email) {
        const w = mailWords(n.kind, n.client, n.detail)
        const mail = frrataEmail({ preview: w.subject, heading: w.subject, message: w.body,
          button: { label: w.button.label, href: `https://${CONSOLE_HOST}${w.button.path}` },
          footer: 'Sent by Frrata about your partner workspace.' })
        const s = await sendEmail({ from: EMAIL_NOTICES_FROM, to: n.email, replyTo: null, subject: w.subject.slice(0, 150), html: mail.html, text: mail.text,
          configurationSet: SES_CONFIG_NOTICES, tenant: 'frrata', messageId: randomUUID(), tenantTag: 'partner' }, now)
          .catch((e) => { console.error('[partner-notices] email', errName(e)); return { ok: false as const, retry: true, code: 'network' } })
        ok = s.ok; code = s.ok ? null : s.code
      }
      await mailQueue.done(n.id, ok, code)
      if (ok) sent++
    }
    if (batch.length < 30) break
  }
  return sent
}
