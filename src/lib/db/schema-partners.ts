// =============================================================================
// FILE: src/lib/db/schema-partners.ts — partners and the stores they built
// (docs/specs/2026-11-07-partner-foundations.md; access: drizzle/0023_partners_access.sql).
// The CHECK lists are built from the TS tuples (PARTNER_SERVICES, BRANDS_NOW), so the two cannot drift.
// =============================================================================

import { sql } from 'drizzle-orm'
import { bigint, boolean, check, date, index, integer, pgTable, primaryKey, text, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { BRANDS_NOW, PARTNER_SERVICES } from '@/domains/partners/terms'
import { PARTNER_ROLES } from '@/domains/partners/team'
import { sqlList } from '@/domains/tenancy/roles'
import { at, createdAt, id, money, tenants } from './schema'
import { staffStepups } from './schema-staff'
import { MAX_BILL_PAISE } from '@/domains/partners/bills'


/**
 * A developer, designer or agency who builds stores for brands. Platform scope: frata_app has NO grant and reads
 * its own row only through app_my_partner(uid); frata_admin reviews. Status is derived: applied → approved_at or
 * declined_at. Never a status column.
 */
export const partners = pgTable('partners', {
  id: id(),
  userId: uuid('user_id').notNull().unique(),
  email: text('email').notNull(),
  name: text('name').notNull(),
  businessName: text('business_name').notNull().default(''),
  phone: text('phone').notNull(),
  city: text('city').notNull(),
  services: text('services').array().notNull().default(sql`'{}'::text[]`),
  workUrl: text('work_url').notNull().default(''),
  brandsNow: text('brands_now').notNull(),
  termsVersion: integer('terms_version').notNull(),
  agreedAt: at('agreed_at').notNull(),
  appliedAt: at('applied_at').notNull().defaultNow(),
  approvedAt: at('approved_at'),
  approvedBy: uuid('approved_by'),
  declinedAt: at('declined_at'),
  declinedBy: uuid('declined_by'),
  declineReason: text('decline_reason'),
  /** Frrata paused this partner (Admin, admin_end_partner): every partner person's access ends; links and the share stay. */
  suspendedAt: at('suspended_at'),
  suspendedBy: uuid('suspended_by'),
  suspendReason: text('suspend_reason'),
}, (t) => [
  check('partners_services', sql`${t.services} <@ array[${sql.raw(sqlList(PARTNER_SERVICES.map(([k]) => k)))}]::text[]`),
  check('partners_brands_now', sql`${t.brandsNow} in (${sql.raw(sqlList(BRANDS_NOW.map(([k]) => k)))})`),
  check('partners_decided_once', sql`not (${t.approvedAt} is not null and ${t.declinedAt} is not null)`),
  index('partners_to_review').on(t.appliedAt).where(sql`${t.approvedAt} is null and ${t.declinedAt} is null`),
])

/**
 * One row per store a partner built: the attribution (created_at, set once when the store is created) and the
 * terms snapshotted from PARTNER_TERMS. share_starts_at is the shop's FIRST opening, written once by a trigger on
 * shop_settings.published_at, so closing and reopening never restarts the window. One active partner per store.
 */
export const partnerLinks = pgTable('partner_links', {
  id: id(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  partnerId: uuid('partner_id').notNull().references(() => partners.id, { onDelete: 'restrict' }),
  createdAt: createdAt(),
  shareBps: integer('share_bps').notNull(),
  shareMonths: integer('share_months').notNull(),
  noticeDays: integer('notice_days').notNull(),
  shareStartsAt: at('share_starts_at'),
  removedAt: at('removed_at'),
  removedBy: uuid('removed_by'),
}, (t) => [
  uniqueIndex('partner_links_one_active').on(t.tenantId).where(sql`${t.removedAt} is null`),
  index('partner_links_partner').on(t.partnerId),
  /** For foreign keys that carry the partner (Studio credits, C1·2: a use or a budget can't name another partner's link). */
  unique('partner_links_partner_id_key').on(t.partnerId, t.id),
  index('partner_links_tenant').on(t.tenantId),
  check('partner_links_terms', sql`${t.shareBps} between 0 and 10000 and ${t.shareMonths} > 0 and ${t.noticeDays} >= 0`),
])

/**
 * The people of a partner (T1a). An invite is a row with no user yet (`user_id` null), claimed only by the invited,
 * confirmed email on an explicit Accept. Platform scope like `partners`: frata_app has no grant (definers only);
 * frata_admin reads. One active partner per person; one active row per email within a partner.
 */
export const partnerMembers = pgTable('partner_members', {
  id: id(),
  partnerId: uuid('partner_id').notNull().references(() => partners.id, { onDelete: 'restrict' }),
  userId: uuid('user_id'),
  email: text('email').notNull(),
  role: text('role').notNull(),
  invitedBy: uuid('invited_by'),
  invitedAt: at('invited_at').notNull().defaultNow(),
  inviteExpiresAt: at('invite_expires_at'),
  acceptedAt: at('accepted_at'),
  removedAt: at('removed_at'),
  removedBy: uuid('removed_by'),
}, (t) => [
  uniqueIndex('partner_members_one_partner').on(t.userId).where(sql`${t.removedAt} is null and ${t.userId} is not null`),
  uniqueIndex('partner_members_email').on(t.partnerId, t.email).where(sql`${t.removedAt} is null`),
  index('partner_members_partner').on(t.partnerId),
  /** For foreign keys that carry the partner (Studio credits, C1·2). */
  unique('partner_members_partner_id_key').on(t.partnerId, t.id),
  check('partner_members_role', sql`${t.role} in (${sql.raw(sqlList(PARTNER_ROLES))})`),
  check('partner_members_email_lower', sql`${t.email} = lower(${t.email})`),
  check('partner_members_accepted_user', sql`(${t.acceptedAt} is null) = (${t.userId} is null)`),
])

/** Which client stores a Lead (or, later, a Builder) works on. The owner works on every store of the partner. */
export const partnerAssignments = pgTable('partner_assignments', {
  partnerMemberId: uuid('partner_member_id').notNull().references(() => partnerMembers.id, { onDelete: 'cascade' }),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  createdAt: createdAt(),
}, (t) => [
  primaryKey({ columns: [t.partnerMemberId, t.tenantId] }),
  index('partner_assignments_tenant').on(t.tenantId),
])


// ════════ Partner passkeys (T1b; docs/plans/2026-11-12-studio-build.md § T1b, reviews folded in). The staff design
// (drizzle/0109) for a partner's people, every row bound to ONE membership (partner_member_id): a person removed from
// one partner never carries a passkey, request or check into another. Platform rows: no role holds any privilege; a
// restrictive deny-all policy; every read and write through the app_partner_pk_* definers (drizzle/0129). ════════

/** A partner person's passkey. Never returned by any definer: only its name and dates. */
export const partnerPasskeys = pgTable('partner_passkeys', {
  id: id(),
  partnerMemberId: uuid('partner_member_id').notNull().references(() => partnerMembers.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull(),
  credentialId: text('credential_id').notNull(),
  publicKey: text('public_key').notNull(),
  counter: bigint('counter', { mode: 'number' }).notNull().default(0),
  transports: text('transports').array().notNull().default(sql`'{}'::text[]`),
  name: text('name').notNull(),
  createdAt: createdAt(),
  lastUsedAt: at('last_used_at'),
}, (t) => [
  uniqueIndex('partner_passkeys_credential').on(t.credentialId),
  index('partner_passkeys_member').on(t.partnerMemberId),
  check('partner_passkeys_name', sql`char_length(${t.name}) between 1 and 40`),
])

/** "Let me add a passkey": the 6-digit code's hash, this browser session, who approved (the partner's owner for a
 *  Lead; a Frrata admin for the owner). `opens_at`: an owner who already has a passkey waits 24 hours (review H2). */
export const partnerPasskeyRequests = pgTable('partner_passkey_requests', {
  id: id(),
  partnerMemberId: uuid('partner_member_id').notNull().references(() => partnerMembers.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull(),
  sessionId: uuid('session_id').notNull(),
  /** The hash of the code the approver sends (passkeys, simpler P2b); null until the request is allowed. */
  codeHash: text('code_hash'),
  createdAt: createdAt(),
  expiresAt: at('expires_at').notNull(),
  opensAt: at('opens_at'),
  /** Allow passkey: the partner owner (a Lead's, a Builder's) or a master admin (an owner's); the code lives 15 minutes. */
  allowedBy: uuid('allowed_by'),
  allowedAt: at('allowed_at'),
  /** A Lead or Builder may save one alone 24 hours after the warning emails went out; never after a stop in 7 days. */
  selfOk: boolean('self_ok').notNull().default(false),
  /** Why it ended without a passkey (with declined_at): stopped, a second request, a check with a passkey, the release. */
  endedReason: text('ended_reason'),
  approvedBy: uuid('approved_by'),
  approvedKind: text('approved_kind'),
  approvedAt: at('approved_at'),
  usedAt: at('used_at'),
  /** The owner said no ("Decline request", partner sign-in mockup screen 10). */
  declinedAt: at('declined_at'),
  /** Context for the approver only (mockup screen 10): "Chrome on Android" from the user agent, the city from Vercel's
   *  edge. Each ≤ 60 characters; gone with the request (its member's removal cascades; a new request replaces it). */
  device: text('device'),
  city: text('city'),
}, (t) => [
  check('partner_passkey_requests_context', sql`(${t.device} is null or length(${t.device}) <= 60) and (${t.city} is null or length(${t.city}) <= 60)`),
  index('partner_passkey_requests_member').on(t.partnerMemberId, t.createdAt),
  // Admin › Today's passkey source (0138 admin_waiting_passkeys): open requests only (speed review on N4's plan).
  index('partner_passkey_requests_open').on(t.createdAt).where(sql`${t.usedAt} is null and ${t.declinedAt} is null and ${t.approvedAt} is null`),
  check('partner_passkey_requests_kind', sql`${t.approvedKind} is null or ${t.approvedKind} in ('owner','staff')`),
  check('partner_passkey_requests_ended', sql`${t.endedReason} is null or ${t.endedReason} in ('stopped','twice','checked','release')`),
])

export const partnerWebauthnChallenges = pgTable('partner_webauthn_challenges', {
  id: id(),
  partnerMemberId: uuid('partner_member_id').notNull().references(() => partnerMembers.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull(),
  sessionId: uuid('session_id').notNull(),
  purpose: text('purpose').notNull(),
  challenge: text('challenge').notNull(),
  createdAt: createdAt(),
  expiresAt: at('expires_at').notNull(),
  usedAt: at('used_at'),
}, (t) => [
  index('partner_webauthn_challenges_user').on(t.userId, t.sessionId),
  check('partner_webauthn_challenges_purpose', sql`${t.purpose} in ('confirm','add')`),
])

/** A passkey check on this browser session: 12 hours, the cookie's token kept only as a hash (prefix `partner:`). */
export const partnerStepups = pgTable('partner_stepups', {
  id: id(),
  partnerMemberId: uuid('partner_member_id').notNull().references(() => partnerMembers.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull(),
  sessionId: uuid('session_id').notNull(),
  /** The partner passkey that made this check; null when a staff check made it (passkeys, simpler P1: one way). */
  passkeyId: uuid('passkey_id').references(() => partnerPasskeys.id, { onDelete: 'cascade' }),
  /** The staff check that made this one: it ends with it (staff sign-out, expiry, removal from staff). */
  staffStepupId: uuid('staff_stepup_id').references(() => staffStepups.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull(),
  createdAt: createdAt(),
  expiresAt: at('expires_at').notNull(),
}, (t) => [
  uniqueIndex('partner_stepups_token').on(t.tokenHash),
  index('partner_stepups_user').on(t.userId, t.sessionId),
  index('partner_stepups_staff').on(t.staffStepupId),
  check('partner_stepups_one_source', sql`num_nonnulls(${t.passkeyId}, ${t.staffStepupId}) = 1`),
])

export const partnerPasskeyTries = pgTable('partner_passkey_tries', {
  id: id(),
  userId: uuid('user_id').notNull(),
  sessionId: uuid('session_id').notNull(),
  kind: text('kind').notNull(),
  at: at('at').notNull().default(sql`now()`),
}, (t) => [
  index('partner_passkey_tries_user').on(t.userId, t.kind, t.at),
  check('partner_passkey_tries_kind', sql`${t.kind} in ('check','request','approve')`),
])

// ── P2 Clients (docs/plans/2026-11-16-p2-clients.md): the partner's OWN billing to its clients ────────────────────────
// A private book: Frrata never sends, collects or reads it. Platform scope with no grant to any Frrata role (frata_app,
// frata_admin, frata_builder): RLS on, a restrictive definer_only policy, read and written only by the partner definers
// in drizzle/0147, which take the partner from the caller's own partner_members row and re-check the link.
// Keyed by (partner, store): a store that leaves and comes back finds its book. Money in paise, ₹1 to ₹10 crore.

/** How the partner bills a client: a project (one amount) or a retainer (an amount a month and the next bill's day). */
export const partnerClientDeals = pgTable('partner_client_deals', {
  partnerId: uuid('partner_id').notNull().references(() => partners.id, { onDelete: 'restrict' }),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  kind: text('kind').notNull(),
  amount: money('amount').notNull(),
  renewsOn: date('renews_on'),
  updatedAt: at('updated_at').notNull().defaultNow(),
  updatedBy: uuid('updated_by').notNull().references(() => partnerMembers.id, { onDelete: 'restrict' }),
}, (t) => [
  primaryKey({ columns: [t.partnerId, t.tenantId] }),
  check('partner_client_deals_kind', sql`${t.kind} in ('project','retainer')`),
  check('partner_client_deals_amount', sql`${t.amount} between 100 and ${sql.raw(String(MAX_BILL_PAISE))}`),
  check('partner_client_deals_renews', sql`${t.kind} = 'retainer' or ${t.renewsOn} is null`),
])

/** A bill the partner recorded for a client. Its state (paid, overdue, due) is derived (`billState`), never stored. */
export const partnerClientBills = pgTable('partner_client_bills', {
  id: id(),
  partnerId: uuid('partner_id').notNull().references(() => partners.id, { onDelete: 'restrict' }),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  label: text('label').notNull(),
  number: text('number'),
  amount: money('amount').notNull(),
  dueOn: date('due_on').notNull(),
  paidAt: at('paid_at'),
  paidBy: uuid('paid_by').references(() => partnerMembers.id, { onDelete: 'restrict' }),
  createdAt: createdAt(),
  createdBy: uuid('created_by').notNull().references(() => partnerMembers.id, { onDelete: 'restrict' }),
}, (t) => [
  index('partner_client_bills_client').on(t.partnerId, t.tenantId, t.dueOn),
  index('partner_client_bills_unpaid').on(t.partnerId, t.dueOn).where(sql`${t.paidAt} is null`),
  check('partner_client_bills_label', sql`length(${t.label}) between 1 and 60`),
  check('partner_client_bills_number', sql`${t.number} is null or ${t.number} ~ '^[A-Za-z0-9/-]{1,20}$'`),
  check('partner_client_bills_amount', sql`${t.amount} between 100 and ${sql.raw(String(MAX_BILL_PAISE))}`),
  check('partner_client_bills_paid', sql`(${t.paidAt} is null) = (${t.paidBy} is null)`),
])

/** Bill writes counted before they run (60 a person a minute, failing closed); its own table, so the passkey limits stay. */
export const partnerBillTries = pgTable('partner_bill_tries', {
  id: id(),
  userId: uuid('user_id').notNull(),
  at: at('at').notNull().default(sql`now()`),
}, (t) => [
  index('partner_bill_tries_user').on(t.userId, t.at),
  index('partner_bill_tries_at').on(t.at),
])

/**
 * A store owner asks a partner to take the store on (docs/specs/2026-11-23-add-partner.md). Named by the partner
 * owner's email: the store never learns whether that email is a partner until one accepts. Written only by definers
 * (drizzle/0174); frata_app reads its own store's rows. State is derived from the stamps and `expires_at`. A partner
 * who accepts gets a link with no share (owner, 2026-11-23: "no revenue share").
 */
export const partnerRequests = pgTable('partner_requests', {
  id: id(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  email: text('email').notNull(),
  createdBy: uuid('created_by').notNull(),
  createdAt: createdAt(),
  expiresAt: at('expires_at').notNull(),
  acceptedAt: at('accepted_at'),
  declinedAt: at('declined_at'),
  cancelledAt: at('cancelled_at'),
  /** The partner that answered (set by the answer definer from the caller's own partner, never from input). */
  partnerId: uuid('partner_id').references(() => partners.id, { onDelete: 'restrict' }),
}, (t) => [
  uniqueIndex('partner_requests_one_open').on(t.tenantId)
    .where(sql`${t.acceptedAt} is null and ${t.declinedAt} is null and ${t.cancelledAt} is null`),
  index('partner_requests_email').on(t.email).where(sql`${t.acceptedAt} is null and ${t.declinedAt} is null and ${t.cancelledAt} is null`),
  check('partner_requests_email', sql`${t.email} = lower(${t.email}) and char_length(${t.email}) between 3 and 254`),
  check('partner_requests_one_end', sql`num_nonnulls(${t.acceptedAt}, ${t.declinedAt}, ${t.cancelledAt}) <= 1`),
])
