import { SUPPORT_REASON_LABEL, type SupportReason } from '@/domains/support/session'
import type { AskPage } from '@/domains/settings/owner-only'

// =============================================================================
// FILE: src/domains/email/notices.ts — WHAT A FRRATA NOTICE SAYS (spec § E·1; mockup v2 screen 8). Pure. A notice is
// worded when it is shown or emailed, from its source row (a billing notice, a support visit) or from Admin's own
// plain text — never stored twice. Money and dates arrive already formatted (src/lib/format*.ts on the server).
// =============================================================================

export const NOTICE_TYPES = ['billing', 'security', 'frrata_action', 'needs_you', 'product_update'] as const
export type NoticeType = (typeof NOTICE_TYPES)[number]
export const REQUIRED_TYPES: readonly NoticeType[] = ['billing', 'security', 'frrata_action']
/** The types a person may switch email off for (required ones are locked on the server too). */
export const OPTIONAL_TYPES = ['needs_you', 'product_update', 'new_order'] as const
export type OptionalType = (typeof OPTIONAL_TYPES)[number]
/** Absent preference → this (spec: new order off by default; owner call 6). */
export const DEFAULT_EMAIL: Record<OptionalType, boolean> = { needs_you: true, product_update: false, new_order: false }

export const TYPE_LABEL: Record<NoticeType, string> = {
  billing: 'Billing', security: 'Security', frrata_action: 'Frrata acted on your store', needs_you: 'Needs you', product_update: 'Frrata update',
}

/** Colour by kind (D·1, docs/plans/2026-12-02-partner-notices.md), one source read by the badge and the unread dot.
 *  `needs_you` reads warn, not an invented sixth tone — `console/brand/_components/review-card.tsx` already colours
 *  the same label that way; built as drawn would have forked the design system for no reason (a deviation from the
 *  mockup's own invented "action colour", caught only once the existing component was read, not before). */
export function noticeTone(type: NoticeType): 'ok' | 'warn' | 'danger' | 'info' | 'neutral' {
  switch (type) {
    case 'billing': return 'warn'
    case 'security': return 'danger'
    case 'frrata_action': return 'info'
    case 'needs_you': return 'warn'
    case 'product_update': return 'neutral'
  }
}

export type NoticeSource =
  | { kind: 'billing_notice'; billingKind: string; amount: string; debitAt: string | null; invoiceNumber: string | null }
  | { kind: 'support_session'; reason: string; minutes: number | null }
  | { kind: 'admin'; title: string; body: string | null }
  /** A3: 3 days before a trial the shop started ends (required: it is about money). */
  | { kind: 'addon_trial'; name: string; monthly: string; day: string }
  /** OE·2: an order's change still waiting 24 hours for the shopper's payment (its number as stored; money formatted). */
  | { kind: 'edit_payment'; number: string; amount: string }
  /** PP1: the store's partner asks the owner to update a page only the owner or a Manager changes now (its fixed address). */
  | { kind: 'ask_owner'; page: AskPage }
  /** One-address P1: the store's partner changed the brand on an open store; it waits for the owner's yes (O17). */
  | { kind: 'brand'; summary: string; area?: 'checkout' }

export type NoticeWords = { title: string; body: string }

/** The drawer's one footer link, worded by where it actually goes (words rule 5: a verb and a thing) — never a
 *  fixed "See Brand" for every notice (e2e 93-owner-only caught this: an `ask_owner` notice's link pointed at
 *  Settings but read "See Brand"). Checked by prefix, most specific first. */
export function noticeLinkLabel(href: string): string {
  if (href.startsWith('/console/brand/checkout')) return 'See checkout'
  if (href.startsWith('/console/brand')) return 'See Brand'
  if (href.startsWith('/console/settings/billing')) return 'See billing'
  if (href.startsWith('/console/settings/people')) return 'See people'
  if (href.startsWith('/console/settings/')) return 'See settings'
  if (href.startsWith('/console/activity')) return 'See activity'
  if (href.startsWith('/console/apps')) return 'See the app'
  if (href.startsWith('/console/orders/')) return 'See the order'
  if (href.startsWith('/console/content')) return 'See content'
  return 'Open'
}

/** What a partner's ask names (PP1 mockup § Words; the invoice line is ours, the mockup drew three). */
const ASKED: Record<AskPage, string> = { contact: 'the grievance officer', policies: 'your policies', business: 'Business and GST', invoices: 'your invoice details', store: 'what you sell' }

export function noticeWords(s: NoticeSource, shopName: string): NoticeWords {
  switch (s.kind) {
    case 'billing_notice':
      if (s.billingKind === 'debit_notice') return { title: `${s.amount} will be debited${s.debitAt ? ` on ${s.debitAt}` : ''}`, body: `${shopName}'s Frrata bill${s.invoiceNumber ? ` ${s.invoiceNumber}` : ''}. Nothing to do if this looks right.` }
      if (s.billingKind === 'failed') return { title: `Your payment of ${s.amount} didn't go through`, body: `We'll try again. Pay now from Plan and billing to keep ${shopName} running without a break.` }
      if (s.billingKind === 'acknowledge') return { title: `${s.amount} is due on your Frrata bill`, body: `${shopName}'s bill${s.invoiceNumber ? ` ${s.invoiceNumber}` : ''} is still unpaid. Pay it from Plan and billing.` }
      return { title: `Your Frrata bill: ${s.amount}`, body: `${shopName}'s bill${s.invoiceNumber ? ` ${s.invoiceNumber}` : ''} is ready in Plan and billing.` }
    case 'support_session': {
      const why = SUPPORT_REASON_LABEL[s.reason as SupportReason] ?? 'Support'
      return { title: 'Frrata support opened your store', body: `${why}${s.minutes ? ` · for ${s.minutes} minutes` : ''}. Every change they make is in Activity.` }
    }
    case 'admin':
      return { title: s.title, body: s.body ?? '' }
    case 'addon_trial':
      return { title: `${s.name} starts at ${s.monthly}/month + GST on ${s.day}`, body: `End the trial before ${s.day} and nothing is charged.` }
    case 'edit_payment':
      return { title: `Order ${s.number} is waiting for ${s.amount}`, body: 'Send the payment link again, or ship without the change.' }
    case 'ask_owner':
      return { title: `Your partner asks you to update ${ASKED[s.page]}`, body: 'See it in Settings.' }
    case 'brand':
      // One-address P2·6: a checkout design change says so (mockup screen 10).
      return { title: s.area === 'checkout' ? 'Your partner changed your checkout' : 'Your partner changed your brand', body: s.summary }
  }
}

/**
 * A notice whose source row is gone (or was never readable): still titled by what it is, never a bare "Notice" (full
 * e2e 2026-11-12: three Billing notices read "Notice"). Admin's own words win when it has them.
 */
export function noticeFallback(n: { sourceKind: string; type: string; title: string | null; body: string | null }): NoticeWords {
  if (n.title) return { title: n.title, body: n.body ?? '' }
  if (n.sourceKind === 'billing_notice') return { title: 'Your Frrata bill', body: 'See it in Plan and billing.' }
  if (n.sourceKind === 'addon_trial') return { title: 'Your app trial ends soon', body: 'See it in Apps.' }
  if (n.sourceKind === 'support_session') return { title: 'Frrata support opened your store', body: 'Every change they made is in Activity.' }
  if (n.sourceKind === 'edit_payment') return { title: 'An order is waiting for the shopper\'s payment', body: 'See it in Orders.' }
  if (n.sourceKind === 'ask_owner') return { title: 'Your partner asks you to update a setting', body: 'See it in Settings.' }
  if (n.sourceKind === 'brand') return { title: 'Your partner changed your brand', body: 'See it in Brand.' }
  return { title: TYPE_LABEL[n.type as NoticeType] ?? 'Frrata update', body: n.body ?? '' }
}
