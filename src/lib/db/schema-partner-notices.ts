// =============================================================================
// FILE: src/lib/db/schema-partner-notices.ts — A PARTNER'S NOTICES (D·1, docs/plans/2026-12-02-partner-notices.md
// § Data; access: the custom migration after these tables, proof tenancy.sql).
//
// Platform scope, no tenant: these tables reach NO Frrata role (frata_app, frata_admin, frata_builder hold no
// grant; RLS on; a restrictive definer_only policy; check:tenant names them) — the same shape as
// schema-credits.ts's partner_credit_notices. A partner has no tenant_id of its own (one partner serves many
// client tenants), so a tenant-scoped policy cannot be the lock here; the definers are the only door, and each
// resolves the caller's own live partner_member_id from their session before reading or writing anything.
// `tenant_id` on `partner_notices` is the row's SUBJECT (which client this is about), never an access key. One
// recipient per row, so the mail queue is the same row, not a second table: no address, no body — both are made
// at send, from the row plus the live membership.
// =============================================================================

import { sql } from 'drizzle-orm'
import { check, index, pgTable, smallint, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { sqlList } from '@/domains/tenancy/roles'
import { PARTNER_NOTICE_KINDS } from '@/domains/partners/notices'
import { at, createdAt, id } from './schema'
import { partnerMembers, partners } from './schema-partners'

// One recipient per row (never a list to fan out from the read side), so read state lives on the row itself —
// no join table, no second lock, and the exact partial index the speed review asked for.
export const partnerNotices = pgTable('partner_notices', {
  id: id(),
  partnerId: uuid('partner_id').notNull().references(() => partners.id, { onDelete: 'cascade' }),
  partnerMemberId: uuid('partner_member_id').notNull().references(() => partnerMembers.id, { onDelete: 'cascade' }),
  kind: text('kind').notNull(),
  /** The client this is about — a fact on the row, never a policy key (the partner has no tenant of its own). */
  tenantId: uuid('tenant_id'),
  /** The two facts every kind's words are built from (src/domains/partners/notices.ts), snapshotted once at write
   *  time — never read back from a tenant table on the partner side, and never re-derivable for `ended` (the
   *  assignment it is about is deleted in the same transaction). */
  client: text('client').notNull(),
  detail: text('detail').notNull().default(''),
  href: text('href'),
  /** One open notice per subject per day (the `app_ask_owner` dedupe pattern): `<kind>:<subject-id>:<partner_member_id>`. */
  dedupe: text('dedupe').notNull(),
  createdAt: createdAt(),
  readAt: at('read_at'),
  /** Mail state for this same row — one recipient, so one send attempt; never a second table. */
  mailSentAt: at('mail_sent_at'),
  mailTries: smallint('mail_tries').notNull().default(0),
  mailFailedAt: at('mail_failed_at'),
  mailError: text('mail_error'),
}, (t) => [
  uniqueIndex('partner_notices_dedupe').on(t.dedupe),
  index('partner_notices_member').on(t.partnerMemberId, t.createdAt),
  index('partner_notices_unread').on(t.partnerMemberId).where(sql`${t.readAt} is null`),
  index('partner_notices_mail_due').on(t.createdAt).where(sql`${t.mailSentAt} is null and ${t.mailFailedAt} is null`),
  check('partner_notices_kind', sql`${t.kind} in (${sql.raw(sqlList(PARTNER_NOTICE_KINDS))})`),
  check('partner_notices_client', sql`char_length(${t.client}) between 1 and 80`),
  check('partner_notices_detail', sql`char_length(${t.detail}) <= 160`),
  check('partner_notices_href', sql`${t.href} is null or ${t.href} ~ '^/partner/[a-z0-9/_-]*$'`),
  check('partner_notices_mail_error', sql`${t.mailError} is null or length(${t.mailError}) <= 40`),
])
