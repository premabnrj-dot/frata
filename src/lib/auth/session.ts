import 'server-only'
import { AsyncLocalStorage } from 'node:async_hooks'
import { cache } from 'react'
import { cookies } from 'next/headers'
import type { User } from '@supabase/supabase-js'
import { createServerSupabase } from '@/lib/supabase/server'
import { accessFor, passkeysState, type Access } from '@/lib/db/platform'
import { AUTH_LOCAL_CLAIMS } from '@/lib/env'
import { staffCookieName, tokenHash } from './staff-cookie'
import { partnerCookieName } from './partner-cookie'

// =============================================================================
// FILE: src/lib/auth/session.ts — WHO IS SIGNED IN, AND WHAT THEY MAY REACH: once per request, shared by requireUser,
// requireMember, requireStaff and requirePartner (speed review 2026-11-11 MED 2).
//
// THE SIGN-IN IS CHECKED ON OUR SIDE (speed plan 1·3; security review 2026-11-29 H1, M1). Every signed-in request:
//   1. the session token is verified: getClaims() (the signature against the project's published keys; for a
//      symmetric key auth-js asks Supabase instead). With AUTH_LOCAL_CLAIMS=off (the rollback, one release) Supabase
//      is asked as well (getUser), the path before 1·3. Never getSession(), which trusts the cookie (check:layers).
//   2. ONE database read, app_access_for_v2 (drizzle/0196), with the claims' user and session id and the step-up
//      cookies' hashes: it answers only while that Supabase session is live (its auth.sessions row, not past
//      not_after, the user not banned, deleted or anonymous) and NULL otherwise. A dead session is signed out:
//      signedInUser() answers null, so every door refuses — requireUser's paths (/start, /handover, /join,
//      /partners/apply, sign-out, requirePartner) as much as a console page, Admin or a support visit.
// The email is auth.users' (the definer's), never the token's: a token's email is as old as the token (L1).
// =============================================================================

/** Outside a render React's cache does not dedupe (a route handler, a server action), so a door that asks several of
 *  the checks below asked Supabase and the access read once per check. Inside `oncePerCall` each runs once per argument
 *  (speed review of the Studio phase, MED-4: requireStudio asked the access read three times on every poll). */
const calls = new AsyncLocalStorage<Map<string, Promise<unknown>>>()
export const oncePerCall = <T>(work: () => Promise<T>): Promise<T> => (calls.getStore() ? work() : calls.run(new Map(), work))
const once = <A extends string[], R>(name: string, fn: (...a: A) => Promise<R>) => (...a: A): Promise<R> => {
  const m = calls.getStore()
  if (!m) return fn(...a)
  const k = [name, ...a].join('\u0000')
  let p = m.get(k) as Promise<R> | undefined
  if (!p) { p = fn(...a); m.set(k, p) }
  return p
}

// Which path this instance runs, logged once, at its first sign-in check (security review LOW2): the mode only, never a
// value or a token.
let modeLogged = false
const logModeOnce = () => {
  if (modeLogged) return
  modeLogged = true
  console.info(`[auth] sign-in check: ${AUTH_LOCAL_CLAIMS ? 'local claims + live session' : 'getUser + live session (AUTH_LOCAL_CLAIMS off)'}`)
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const STEPUP = /^[A-Za-z0-9_-]{43}$/

/** The two claims a signed-in request rests on, from a token already verified: the person (`sub`) and their Supabase
 *  session (`session_id`), both uuids, a signed-in (not anonymous) user. Anything else: null. */
export function tokenOf(claims: unknown): { sub: string; sessionId: string } | null {
  const c = claims as { sub?: unknown; session_id?: unknown; role?: unknown; is_anonymous?: unknown } | null | undefined
  if (!c || typeof c.sub !== 'string' || !UUID.test(c.sub) || typeof c.session_id !== 'string' || !UUID.test(c.session_id)) return null
  if (c.role !== 'authenticated' || c.is_anonymous === true) return null
  return { sub: c.sub, sessionId: c.session_id }
}

/** Step 1: this request's verified token, or null. `local`: the signature alone (no Auth round trip for an asymmetric
 *  key). Otherwise Supabase must also have accepted the token: getClaims asked it already for a symmetric key (no key
 *  id, or HS*: auth-js falls back to getUser), and for an asymmetric one getUser asks now, for the same person. */
async function verifiedToken(local: boolean) {
  const supabase = await createServerSupabase()
  const { data } = await supabase.auth.getClaims().catch(() => ({ data: null }))
  const t = tokenOf(data?.claims)
  if (!t || !data || local) return t
  const alg = data.header?.alg
  if (!data.header?.kid || !alg || alg.startsWith('HS')) return t
  const { data: u, error } = await supabase.auth.getUser().catch(() => ({ data: { user: null }, error: true }))
  return !error && u.user?.id === t.sub ? t : null
}

type Live = { userId: string; sessionId: string; email: string | null; access: Access }

/** Steps 1 and 2: the person, their live session and what they may reach, or null (signed out, or a dead session). */
const liveFor = once('live', async (mode: string): Promise<Live | null> => {
  const t = await verifiedToken(mode === 'local')
  if (!t) return null
  const jar = await cookies()
  const hash = (name: string) => { const v = jar.get(name)?.value; return v && STEPUP.test(v) ? tokenHash(v) : null }
  // Both step-ups join the same query: a support visit and staff access count only with a live staff one (ADR-0007
  // amended 2026-11-12); a store a person works on as a partner only with a live partner one (T1b).
  const a = await accessFor(t.sub, t.sessionId, hash(staffCookieName()), hash(partnerCookieName()))
  if (!a) return null
  const { email, ...access } = a
  return { userId: t.sub, sessionId: t.sessionId, email, access }
})
const liveCached = cache((mode: string) => liveFor(mode))

const CLAIMS_ONLY = 'claims-only'
/** Never under React's cache inside withClaimsOnly (security review 2026-11-29, LOW-5): only the call that asked for
 *  local claims gets them. */
const live = (): Promise<Live | null> => {
  logModeOnce()
  const claimsOnly = !!calls.getStore()?.has(CLAIMS_ONLY)
  const mode = AUTH_LOCAL_CLAIMS || claimsOnly ? 'local' : 'checked'
  return claimsOnly ? liveFor(mode) : liveCached(mode)
}

/** The signed-in person on a live session (id, and auth.users' email), or null. */
export const signedInUser = async (): Promise<User | null> => {
  const l = await live()
  return l ? ({ id: l.userId, email: l.email ?? undefined } as User) : null
}

/** Runs `work` (one call, as oncePerCall) taking the signed-in person from the token's verified claims (getClaims), not
 *  Supabase's /user, whatever AUTH_LOCAL_CLAIMS says. The session is still checked live in the database. Studio's chat
 *  poll (a route handler) since V3b K6. */
export const withClaimsOnly = <T>(work: () => Promise<T>): Promise<T> =>
  calls.run(new Map([[CLAIMS_ONLY, Promise.resolve(true)]]), work)

/** This browser's Supabase session id, from the verified claims, for this person on a live session; null otherwise.
 *  Staff and partner passkeys bind to it. */
export const sessionIdOf = async (userId: string): Promise<string | null> => {
  const l = await live()
  return l?.userId === userId ? l.sessionId : null
}

const stepupProof = async (name: string, userId: string): Promise<{ sessionId: string; hash: string } | null> => {
  const token = (await cookies()).get(name)?.value
  if (!token || !STEPUP.test(token)) return null
  const sessionId = await sessionIdOf(userId)
  return sessionId ? { sessionId, hash: tokenHash(token) } : null
}
/** The staff step-up this request carries: the cookie's hash, and the session it must belong to. Null without one. */
export const staffProof = cache((userId: string) => stepupProof(staffCookieName(), userId))
/** The partner person's step-up this request carries (T1b): the same shape as the staff one, its own cookie. */
export const partnerProof = cache((userId: string) => stepupProof(partnerCookieName(), userId))

const NO_ACCESS: Access = { staffRole: null, staffConfirmedAt: null, partnerConfirmedAt: null, partnerHeld: [], memberships: [], builds: [] }

/** What this person may reach on this live session (app_access_for_v2, read once with signedInUser). Any other person,
 *  or no live session: nothing. */
export const accessOf = async (userId: string): Promise<Access> => {
  const l = await live()
  return l?.userId === userId ? l.access : NO_ACCESS
}

/** Passkeys on or off for everyone (Admin › Staff, drizzle/0171), once per request. */
export const passkeys = cache(once('passkeys', () => passkeysState()))
