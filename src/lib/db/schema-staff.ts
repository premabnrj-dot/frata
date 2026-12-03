import { bigint, check, index, integer, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { at, createdAt, id, platformStaff } from './schema'

// =============================================================================
// FILE: src/lib/db/schema-staff.ts — STAFF PASSKEYS (docs/specs/2026-11-12-staff-passkeys.md; ADR-0007 amended).
// Platform rows, no tenant. NO grant to any app role: every read and write goes through the app_staff_* definers
// (drizzle/0109), and app_access_for_v2 reads the step-ups. Every row belongs to a staff member and goes when they do
// (on delete cascade from platform_staff). Credential ids, public keys and challenges are base64url text; tokens and
// codes are stored only as SHA-256 hex.
// =============================================================================

/** A staff member's passkey. Found by (credential id, user) — never the credential alone. */
export const staffPasskeys = pgTable('staff_passkeys', {
  id: id(),
  userId: uuid('user_id').notNull().references(() => platformStaff.userId, { onDelete: 'cascade' }),
  credentialId: text('credential_id').notNull(),
  publicKey: text('public_key').notNull(),
  counter: bigint('counter', { mode: 'number' }).notNull().default(0),
  transports: text('transports').array().notNull().default(sql`'{}'::text[]`),
  name: text('name').notNull(),
  createdAt: createdAt(),
  lastUsedAt: at('last_used_at'),
}, (t) => [
  uniqueIndex('staff_passkeys_credential').on(t.credentialId),
  index('staff_passkeys_user').on(t.userId),
  check('staff_passkeys_name', sql`char_length(${t.name}) between 1 and 40`),
])

/** "Let me add a passkey": made by the person's own session, approved by another admin who types its code. */
export const staffEnrolmentRequests = pgTable('staff_enrolment_requests', {
  id: id(),
  userId: uuid('user_id').notNull().references(() => platformStaff.userId, { onDelete: 'cascade' }),
  sessionId: uuid('session_id').notNull(),
  /** The hash of the code the approver sends (passkeys, simpler P2b); null until a master admin allows the request. */
  codeHash: text('code_hash'),
  createdAt: createdAt(),
  expiresAt: at('expires_at').notNull(),
  /** Another master admin pressed Allow passkey: the code is theirs to send, for 15 minutes. */
  allowedBy: uuid('allowed_by').references(() => platformStaff.userId, { onDelete: 'cascade' }),
  allowedAt: at('allowed_at'),
  /** The person typed the code on the browser that asked: this session may add one passkey for 10 minutes. */
  approvedBy: uuid('approved_by').references(() => platformStaff.userId, { onDelete: 'cascade' }),
  approvedAt: at('approved_at'),
  usedAt: at('used_at'),
  /** Ended without a passkey: stopped by an admin, a second request ('twice'), a check with a passkey ('checked'). */
  declinedAt: at('declined_at'),
  endedReason: text('ended_reason'),
}, (t) => [
  index('staff_enrolment_requests_user').on(t.userId, t.createdAt),
  check('staff_enrolment_requests_ended', sql`${t.endedReason} is null or ${t.endedReason} in ('stopped','twice','checked','release')`),
])

/** One WebAuthn challenge: bound to (user, session, purpose), 5 minutes, used once. */
export const staffWebauthnChallenges = pgTable('staff_webauthn_challenges', {
  id: id(),
  userId: uuid('user_id').notNull().references(() => platformStaff.userId, { onDelete: 'cascade' }),
  sessionId: uuid('session_id').notNull(),
  purpose: text('purpose').notNull(),
  challenge: text('challenge').notNull(),
  createdAt: createdAt(),
  expiresAt: at('expires_at').notNull(),
  usedAt: at('used_at'),
}, (t) => [
  index('staff_webauthn_challenges_user').on(t.userId, t.sessionId),
  check('staff_webauthn_challenges_purpose', sql`${t.purpose} in ('confirm','add')`),
])

/** A passkey check passed on one browser session: 12 hours, ended by sign-out, the passkey's removal or the person's. */
export const staffStepups = pgTable('staff_stepups', {
  id: id(),
  userId: uuid('user_id').notNull().references(() => platformStaff.userId, { onDelete: 'cascade' }),
  sessionId: uuid('session_id').notNull(),
  passkeyId: uuid('passkey_id').notNull().references(() => staffPasskeys.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull(),
  createdAt: createdAt(),
  expiresAt: at('expires_at').notNull(),
}, (t) => [
  uniqueIndex('staff_stepups_token').on(t.tokenHash),
  index('staff_stepups_user').on(t.userId, t.sessionId),
])

/** Tries, counted inside the definers by kind, failing closed: passkey checks 20 per session in 10 minutes and 60 per
 *  person an hour; requests 5 and 10; approvals (a wrong code is a guess) 5 and 10. */
export const staffPasskeyTries = pgTable('staff_passkey_tries', {
  id: id(),
  userId: uuid('user_id').notNull().references(() => platformStaff.userId, { onDelete: 'cascade' }),
  sessionId: uuid('session_id').notNull(),
  kind: text('kind').notNull(),
  at: at('at').notNull().defaultNow(),
}, (t) => [
  index('staff_passkey_tries_user').on(t.userId, t.kind, t.at),
  check('staff_passkey_tries_kind', sql`${t.kind} in ('check','request','approve')`),
])

/**
 * Security emails about staff (staff passkeys spec § Design 5): a staff member added or removed, a request approved, a
 * passkey added or removed — one row per recipient (the person and every admin), written by the same definer and
 * transaction as the change (ADR-0006), sent by the 5-minute drain through SES's notices set. Platform rows, no grant.
 */
export const staffNotices = pgTable('staff_notices', {
  id: id(),
  toEmail: text('to_email').notNull(),
  kind: text('kind').notNull(),
  about: text('about').notNull(),
  byEmail: text('by_email'),
  detail: text('detail'),
  createdAt: createdAt(),
  attempts: integer('attempts').notNull().default(0),
  sentAt: at('sent_at'),
  claimedAt: at('claimed_at'), // a 2-minute lease while one sender has the row (security re-review F4)
  lastError: text('last_error'),
}, (t) => [
  index('staff_notices_due').on(t.createdAt).where(sql`${t.sentAt} is null`),
  // T1b: the same pipe sends partner security emails (to the person and the partner's owner; drizzle/0129).
  check('staff_notices_kind', sql`${t.kind} in ('staff_added','staff_removed','request_approved','passkey_added','passkey_removed','partner_passkey_added','partner_passkey_removed','partner_request_made','partner_request_approved','partner_role_changed','passkeys_off','passkeys_on','store_invite','store_partner_invite','passkey_request_closed','application_approved','application_declined','member_invited','member_removed')`),
])

/**
 * Platform switches (owner, 2026-11-16: "offer me option to turn off pass key … we should be able to turn it on when we
 * want"). One row per switch, live while `until` is in the future, so a switch left on ends by itself. `passkeys_off`:
 * the passkey check counts as made for getting in (app_access_for_v2, app_partner_need; drizzle/0151) for people who are
 * already staff or live partner people (Builders included); signing in still needs the email, and adding, approving or
 * removing a passkey still needs a real one. At most 7 days a time. Definers only: no role reads or writes this table;
 * Frrata's operator sets it on the owner's word, and a trigger writes the audit row.
 */
export const platformSwitches = pgTable('platform_switches', {
  key: text('key').primaryKey(),
  /** Null: until an Admin turns it back off (owner 2026-11-23: passkeys off for the pilot, from Admin › Staff). */
  until: at('until'),
  setAt: createdAt(),
  setBy: text('set_by').notNull(),
  reason: text('reason').notNull(),
}, (t) => [
  // studio_partners (V3b K6): while set, Studio's database admits a partner person who is not Frrata staff (app_studio_proved).
  check('platform_switches_key', sql`${t.key} in ('passkeys_off', 'studio_partners')`),
  check('platform_switches_reason', sql`length(${t.reason}) between 1 and 200`),
  // At most 30 days a time when it has an end (owner, 2026-11-16; was 7, security review M2); none when set from Admin
  // › Staff (owner, 2026-11-23: "let it be just email … just wish to get started for now"), its banner on every page.
  check('platform_switches_until', sql`${t.until} is null or ${t.until} <= ${t.setAt} + interval '30 days'`),
])
