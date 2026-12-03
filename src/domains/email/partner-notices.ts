import { partnerNoticeWords, type PartnerNoticeKind } from '@/domains/partners/notices'

// =============================================================================
// FILE: src/domains/email/partner-notices.ts — THE PARTNER NOTICE EMAIL (D·1, docs/plans/2026-12-02-partner-notices.md).
// Pure: the same facts and words `partnerNoticeWords` already gives the in-app row, with a subject and a button path
// (mirrors src/domains/email/partner-credits.ts's creditMail). No partner branding (frata-planning research: one
// sender, one trust signal) — this rides the existing frrataEmail layout, worded here, laid out there.
// =============================================================================

export type PartnerNoticeMail = { subject: string; body: string; button: { label: string; path: string } }

const PAGE = '/partner/notices'

export function partnerNoticeMail(kind: PartnerNoticeKind, client: string, detail: string): PartnerNoticeMail {
  const { title, body } = partnerNoticeWords({ kind, client, detail })
  return { subject: title, body, button: { label: 'See Notices', path: PAGE } }
}
