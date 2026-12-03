// =============================================================================
// FILE: src/domains/partners/notices.ts — WHAT A PARTNER NOTICE SAYS (D·1, docs/plans/2026-12-02-partner-notices.md).
// Pure, mirrors src/domains/email/notices.ts's shape. Five events, all FYI (none needs a decision — the one
// decision case, a brand/checkout change, stays on the existing `needs_you` notice and its popup). Words are made
// here from facts already resolved by the writing definer; never stored twice.
// =============================================================================

export const PARTNER_NOTICE_KINDS = ['approved', 'declined', 'ended', 'assigned', 'budget_raised', 'member_joined'] as const
export type PartnerNoticeKind = (typeof PARTNER_NOTICE_KINDS)[number]

export const PARTNER_NOTICE_LABEL: Record<PartnerNoticeKind, string> = {
  approved: 'Approved', declined: 'Declined', ended: 'Clients', assigned: 'Clients', budget_raised: 'Credits', member_joined: 'Team',
}

/** Every partner notice today is FYI; kept as a function (not a constant) so a later, genuinely actionable kind
 *  doesn't get missed the way the first draft's colour mapping was redrawn per screen. */
export function partnerNoticeTone(kind: PartnerNoticeKind): 'ok' | 'neutral' {
  return kind === 'approved' ? 'ok' : 'neutral'
}

/** What the writing definer snapshots, per kind — `client` and `detail` are the only two facts stored (a flat
 *  shape, never a jsonb blob of per-kind fields): there is nothing left to join against later for some of these
 *  (`ended` deletes the assignment it is about), so every kind snapshots at write time, the same as the others.
 *  Every recipient is told in the second person ("you"), since every kind's one recipient is the person it is
 *  about — `assigned` goes to the person assigned, never to the owner who assigned them. */
export type PartnerNoticeRow = { kind: PartnerNoticeKind; client: string; detail: string }
export type PartnerNoticeWords = { title: string; body: string }

export function partnerNoticeWords(r: PartnerNoticeRow): PartnerNoticeWords {
  switch (r.kind) {
    case 'approved': return { title: `${r.client} approved your change`, body: r.detail }
    case 'declined': return { title: `${r.client} declined your change`, body: r.detail }
    case 'ended': return { title: `${r.client} ended the engagement`, body: '' }
    case 'assigned': return { title: `You were assigned to ${r.client}`, body: 'You can now build and review for this client.' }
    case 'budget_raised': return { title: `${r.client}'s budget is now ${r.detail} credits`, body: '' }
    // D·2: client holds the joined person's own email (this event has no client store); detail is their role.
    case 'member_joined': return { title: `${r.client} joined your team`, body: `They're now a ${r.detail === 'builder' ? 'Builder' : 'Lead'} on your team.` }
  }
}
