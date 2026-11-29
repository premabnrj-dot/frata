import 'server-only'
import { randomBytes, randomInt } from 'node:crypto'
import { sql } from 'drizzle-orm'
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server'
import { adminDb } from '@/lib/db/admin'
import { confirmedRecently, type StaffIdentity, type StaffOk } from '@/lib/auth/require-staff'
import { tokenHash, type PasskeySite } from '@/lib/auth/staff-cookie'
import { enrolCodeHash, passkeyCeremony, type PasskeyStore, type Result, type StoredKey, type Who } from '@/lib/auth/webauthn'
import type { GateState } from '@/domains/auth/gate-state'
import { passkeyProvider } from '@/domains/auth/passkey-providers'
import { errName } from '@/lib/log'

// =============================================================================
// FILE: src/lib/admin/passkeys.ts — STAFF PASSKEYS (docs/specs/2026-11-12-staff-passkeys.md; ADR-0007 amended).
// The one module that calls the app_staff_* definers (drizzle/0109). The ceremony itself (options, verification, the
// counter) is the shared one in src/lib/auth/webauthn.ts; this file is its staff store and the staff-only steps
// (request, approve, remove, list). A check that passes returns a random token for the step-up cookie; the database
// keeps only its hash. Before a step-up the caller holds a StaffIdentity (never a StaffOk); after it, a StaffOk.
// =============================================================================

export type Proof = { sessionId: string; hash: string }
export type { Result, GateState }

/** The reasons a definer refuses, as people read them. Anything else: "Something went wrong. Try again." */
const SAYS: Record<string, string> = {
  too_many: 'Too many tries. Wait 10 minutes and try again.',
  no_passkey: 'No passkey yet. Ask another master admin for one.',
  no_request: 'That request has ended.',
  passkeys_off: 'Passkeys are off. Nothing to ask for.',
  not_allowed: 'Adding a passkey needs another master admin to allow it first.',
  no_challenge: 'That took too long. Try again.',
  replay: 'Not confirmed. Try again, or use your other passkey.',
  duplicate: 'This passkey is already added.',
  too_many_passkeys: 'You have 10 passkeys. Remove one first.',
  bad_name: 'Give the passkey a name of 1 to 40 characters.',
  not_admin: 'Only a master admin can do that.',
  confirm_first: 'Confirm with your passkey first.',
  own_request: 'Another master admin must allow your request.',
  bad_code: 'That code doesn\'t match an open request.',
  not_staff: 'That person is not Frrata staff.',
  in_use: 'You are signed in with this passkey. Use your other passkey, then remove it.',
  not_found: 'That passkey is already gone.',
}
const one = async <T>(q: ReturnType<typeof sql>): Promise<T> => (await adminDb().execute<{ r: T }>(q))[0]!.r
const who = (s: StaffIdentity | StaffOk): Who | null => (s.sessionId ? { userId: s.userId, sessionId: s.sessionId } : null)
const codeHash = (code: string) => enrolCodeHash('staff-enrol', code)

/** The staff side's five calls (drizzle/0109, 0111), all as frata_admin. */
const store: PasskeyStore = {
  credentials: (w) => one(sql`select app_staff_credentials(${w.userId}::uuid) as r`),
  challenge: async (w, purpose, stepup, challenge) => { await adminDb().execute(sql`select app_staff_challenge(${w.userId}::uuid, ${w.sessionId}::uuid, ${purpose}, ${stepup}, ${challenge})`) },
  take: (w, purpose, challenge, credential) => one<StoredKey | { ok: true } | null>(sql`select app_staff_take_challenge(${w.userId}::uuid, ${w.sessionId}::uuid, ${purpose}, ${challenge}, ${credential}) as r`),
  confirm: async (w, challenge, passkeyId, counter, hash) => { await adminDb().execute(sql`select app_staff_confirm(${w.userId}::uuid, ${w.sessionId}::uuid, ${challenge}, ${passkeyId}::uuid, ${counter}, ${hash})`) },
  add: (w, stepup, credential, publicKey, counter, transports, name) => one<string>(sql`select app_staff_add_passkey(${w.userId}::uuid, ${w.sessionId}::uuid, ${stepup},
      ${credential}, ${publicKey}, ${counter}, ${transports}::text[], ${name}) as r`),
}
// Named by its password manager when the authenticator says which ("iCloud Keychain"), as partner passkeys are (passkeys,
// simpler P0): the gate's "No passkey on this browser" names where each one is saved.
const ceremony = passkeyCeremony({ rpName: 'Frrata Admin', tag: 'passkeys', says: SAYS, tokenHash, store, nameFor: passkeyProvider })
const run = ceremony.run
const signInAgain = { ok: false as const, error: 'Sign in again.' }
const stepupOf = (w: Who, proof: Proof | null) => (proof?.sessionId === w.sessionId ? proof.hash : null)

/** What the gate screen shows: confirm, ask, or add. */
export async function gateState(identity: StaffIdentity | StaffOk): Promise<GateState | null> {
  const w = who(identity)
  if (!w) return null
  return one<GateState | null>(sql`select app_staff_state(${w.userId}::uuid, ${w.sessionId}::uuid) as r`)
}

export async function confirmOptions(identity: StaffIdentity | StaffOk, site: PasskeySite): Promise<Result<unknown>> {
  const w = who(identity)
  return w ? ceremony.confirmOptions(w, site) : signInAgain
}
/** Checks the browser's answer and makes the step-up. Returns the cookie's token. */
export async function confirmVerify(identity: StaffIdentity | StaffOk, response: AuthenticationResponseJSON, site: PasskeySite): Promise<Result<string>> {
  const w = who(identity)
  return w ? ceremony.confirmVerify(w, response, site) : signInAgain
}
/** Options for "Add passkey": allowed with a live step-up on this session (a second device) or this session's
 *  approved request — the definer decides. */
export async function addOptions(identity: StaffIdentity | StaffOk, proof: Proof | null, site: PasskeySite): Promise<Result<unknown>> {
  const w = who(identity)
  return w ? ceremony.addOptions(w, identity.email, new TextEncoder().encode(identity.userId), stepupOf(w, proof), site) : signInAgain
}
/** Returns the new passkey's id and the name it was stored under (its password manager's, when the device says). */
export async function addVerify(identity: StaffIdentity | StaffOk, proof: Proof | null, response: RegistrationResponseJSON, name: string, site: PasskeySite): Promise<Result<{ id: string; name: string }>> {
  const w = who(identity)
  if (!w) return signInAgain
  return ceremony.addVerify(w, stepupOf(w, proof), response, name, site)
}

/** Passkeys, simpler P1 (one way): right after a staff check, the partner check for the person's live partner membership,
 *  tied to that staff check in the database (drizzle/0190). Returns the partner cookie's token, or null when the person is
 *  not a live partner member. Never fails the staff check: a refusal is logged by name and reads as null. */
export async function partnerCheckFromStaff(identity: StaffIdentity | StaffOk, staffToken: string): Promise<string | null> {
  const w = who(identity)
  if (!w) return null
  const token = randomBytes(32).toString('base64url')
  try {
    const at = await one<string | null>(sql`select app_partner_pk_from_staff(${w.userId}::uuid, ${w.sessionId}::uuid, ${tokenHash(staffToken)}, ${tokenHash(token)}) as r`)
    return at ? token : null
  } catch (err) { console.error('[passkeys] partner from staff', errName(err)); return null }
}

/** "Send request" (screens 6b, 7): no code now. Null: another browser had asked too, and both ended ('twice'). */
export async function requestPasskey(identity: StaffIdentity | StaffOk): Promise<Result<{ expiresAt: string | null }>> {
  const w = who(identity)
  if (!w) return { ok: false, error: 'Sign in again.' }
  return run('request', async () => ({ expiresAt: await one<string | null>(sql`select app_staff_request(${w.userId}::uuid, ${w.sessionId}::uuid, null) as r`) }))
}

/** Allow passkey (Frrata Admin › Staff): another master admin allows a request and gets the code to send (15 minutes). */
export async function allowRequest(staff: StaffOk, proof: Proof, email: string, requestId: string): Promise<Result<{ code: string }>> {
  if (!confirmedRecently(staff)) return { ok: false, error: SAYS.confirm_first! }
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
  return run('allow', async () => { await one<string>(sql`select app_staff_allow(${staff.userId}::uuid, ${proof.sessionId}::uuid, ${proof.hash}, ${email}, ${codeHash(code)}, ${requestId}::uuid) as r`); return { code } })
}

/** The person types the code on the browser that asked. False: not that code, or it ended. */
export async function redeemCode(identity: StaffIdentity | StaffOk, code: string): Promise<Result<boolean>> {
  const w = who(identity)
  if (!w) return signInAgain
  return run('redeem', () => one<boolean>(sql`select app_staff_redeem(${w.userId}::uuid, ${w.sessionId}::uuid, ${codeHash(code)}) as r`))
}

/** Stop request (Frrata Admin › Staff). */
export async function stopRequest(staff: StaffOk, proof: Proof, email: string): Promise<Result<null>> {
  return run('stop', async () => { await adminDb().execute(sql`select app_staff_stop(${staff.userId}::uuid, ${proof.sessionId}::uuid, ${proof.hash}, ${email})`); return null })
}

export async function removePasskey(staff: StaffOk, proof: Proof, passkeyId: string): Promise<Result<string>> {
  if (!confirmedRecently(staff)) return { ok: false, error: SAYS.confirm_first! }
  return run('remove', () => one<string>(sql`select app_staff_remove_passkey(${staff.userId}::uuid, ${proof.sessionId}::uuid, ${proof.hash}, ${passkeyId}::uuid) as r`))
}

export type StaffRow = { userId: string; email: string; role: 'admin' | 'support'; since: string; lastConfirmedAt: string | null
  passkeys: { id: string; name: string; createdAt: string; lastUsedAt: string | null }[]; request: { id: string; createdAt: string; approved: boolean; allowedUntil: string | null } | null }
/** Admin › Staff: everyone (admins) or yourself (support), with passkeys and open requests — never key material. */
export async function staffWithPasskeys(staff: StaffOk, proof: Proof): Promise<StaffRow[]> {
  return one<StaffRow[]>(sql`select app_staff_list(${staff.userId}::uuid, ${proof.sessionId}::uuid, ${proof.hash}) as r`)
}

/** Admin › Staff's switch (drizzle/0171 app_admin_passkeys_set): an Admin turns passkeys off for everyone, with their own
 *  passkey in the last 5 minutes (`proof`, this session's step-up), or on (no check). Off has no end date. */
export async function setPasskeysOff(staff: StaffOk, proof: Proof | null, off: boolean): Promise<Result<boolean>> {
  const w = who(staff)
  if (!w) return { ok: false, error: 'Sign in again.' }
  return run('passkeys switch', () => one<boolean>(sql`select app_admin_passkeys_set(${w.userId}::uuid, ${w.sessionId}::uuid, ${stepupOf(w, proof)}, ${off}) as r`))
}
