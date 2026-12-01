// The sign-in checked on our side (speed plan 1·3; security review 2026-11-29 H1, M1, L1): signedInUser() answers only
// for a verified token whose session the database says is live (accessFor = app_access_for_v2, null when dead), with
// the claims' own session id on every call, a member with no step-up cookie included. AUTH_LOCAL_CLAIMS on: Supabase
// Auth is never asked; off: it is asked once (getUser), unless getClaims asked it already (a symmetric key).
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const U = '0b0b0b0b-0000-4000-8000-000000000001', S = '11111111-2222-4333-8444-555555555555'
const st = { local: true, claims: {} as Record<string, unknown> | null, header: { alg: 'ES256', kid: 'k1' } as Record<string, string | undefined>,
  user: { id: U } as { id: string } | null, cookies: {} as Record<string, string> }
vi.mock('@/lib/env', () => ({ get AUTH_LOCAL_CLAIMS() { return st.local }, VERCEL_ENV: '', E2E_FIXTURES: false }))
const getUser = vi.fn(async () => (st.user ? { data: { user: st.user }, error: null } : { data: { user: null }, error: { status: 403 } }))
const getClaims = vi.fn(async () => (st.claims ? { data: { claims: st.claims, header: st.header } } : { data: null, error: { status: 401 } }))
vi.mock('@/lib/supabase/server', () => ({ createServerSupabase: async () => ({ auth: { getUser, getClaims } }) }))
vi.mock('next/headers', () => ({ cookies: async () => ({ get: (n: string) => (st.cookies[n] ? { value: st.cookies[n] } : undefined) }) }))
const accessFor = vi.fn()
vi.mock('@/lib/db/platform', () => ({ accessFor }))

const LIVE = { email: 'riya@kesarstudio.in', staffRole: 'support', staffConfirmedAt: null, partnerConfirmedAt: null, partnerHeld: [],
  memberships: [{ tenantId: 't1', tenantName: 'Kesar', role: 'owner', supportSessionId: null }], builds: [] }

beforeEach(() => {
  vi.resetModules(); getUser.mockClear(); getClaims.mockClear(); accessFor.mockReset(); accessFor.mockResolvedValue(LIVE)
  Object.assign(st, { local: true, claims: { sub: U, session_id: S, role: 'authenticated', email: 'old@token.test' }, header: { alg: 'ES256', kid: 'k1' }, user: { id: U }, cookies: {} })
})
const session = () => import('../session')

describe('signedInUser', () => {
  it('a live session: the person, auth.users\' email (never the token\'s), the claims\' session sent with no step-up cookie', async () => {
    const { signedInUser, sessionIdOf } = await session()
    expect(await signedInUser()).toEqual({ id: U, email: 'riya@kesarstudio.in' })
    expect(accessFor).toHaveBeenCalledWith(U, S, null, null)
    expect(await sessionIdOf(U)).toBe(S)
  })
  it('a dead session (the database answers null): signed out, and nothing reachable, staff role included', async () => {
    accessFor.mockResolvedValue(null)
    const { signedInUser, accessOf, sessionIdOf, staffProof } = await session()
    st.cookies[(await import('../staff-cookie')).staffCookieName()] = 'a'.repeat(43)
    expect(await signedInUser()).toBeNull()
    expect(await accessOf(U)).toMatchObject({ staffRole: null, memberships: [], builds: [], staffConfirmedAt: null })
    expect(await sessionIdOf(U)).toBeNull()
    expect(await staffProof(U)).toBeNull()
  })
  it('requireUser refuses a dead session (/start, /handover, /join, /partners/apply, sign-out, requirePartner)', async () => {
    accessFor.mockResolvedValue(null)
    vi.doMock('@/lib/public-env', () => ({ isAuthConfigured: () => true }))
    const { requireUser } = await import('../require-user')
    expect(await requireUser()).toMatchObject({ ok: false, reason: 'signed_out' })
  })
  it.each([
    ['no session id', { sub: U, role: 'authenticated' }],
    ['a session id that is not a uuid', { sub: U, session_id: 'x', role: 'authenticated' }],
    ['a sub that is not a uuid', { sub: 'u1', session_id: S, role: 'authenticated' }],
    ['the anon role', { sub: U, session_id: S, role: 'anon' }],
    ['an anonymous user', { sub: U, session_id: S, role: 'authenticated', is_anonymous: true }],
  ])('%s: signed out, and the database is not asked', async (_, claims) => {
    st.claims = claims
    const { signedInUser } = await session()
    expect(await signedInUser()).toBeNull()
    expect(accessFor).not.toHaveBeenCalled()
  })
  it('a token getClaims refuses (bad signature, expired): signed out', async () => {
    st.claims = null
    const { signedInUser } = await session()
    expect(await signedInUser()).toBeNull()
    expect(accessFor).not.toHaveBeenCalled()
  })
  it('the step-up cookies go as their hashes, the session always the claims\' own', async () => {
    const { staffCookieName } = await import('../staff-cookie'), { partnerCookieName } = await import('../partner-cookie')
    st.cookies[staffCookieName()] = 'a'.repeat(43); st.cookies[partnerCookieName()] = 'b'.repeat(43)
    const { accessOf } = await session()
    await accessOf(U)
    const [uid, sid, sh, ph] = accessFor.mock.calls[0]!
    expect([uid, sid]).toEqual([U, S])
    expect(sh).toMatch(/^[0-9a-f]{64}$/); expect(ph).toMatch(/^[0-9a-f]{64}$/); expect(sh).not.toBe(ph)
  })
})

describe('AUTH_LOCAL_CLAIMS', () => {
  it('on: Supabase Auth is not asked', async () => {
    const { signedInUser } = await session()
    expect(await signedInUser()).not.toBeNull()
    expect(getUser).not.toHaveBeenCalled()
  })
  it('off, an asymmetric token: Supabase is asked once, and refusing it signs out', async () => {
    st.local = false
    let s = await session()
    expect(await s.signedInUser()).not.toBeNull()
    expect(getUser).toHaveBeenCalledTimes(1)
    vi.resetModules(); st.user = null; s = await session()
    expect(await s.signedInUser()).toBeNull()
    vi.resetModules(); st.user = { id: '0b0b0b0b-0000-4000-8000-000000000009' }; s = await session()
    expect(await s.signedInUser()).toBeNull() // Supabase's person must be the token's
  })
  it('off, a symmetric token: getClaims already asked Supabase, so nothing more', async () => {
    st.local = false; st.header = { alg: 'HS256' }
    const { signedInUser } = await session()
    expect(await signedInUser()).not.toBeNull()
    expect(getUser).not.toHaveBeenCalled()
  })
  it('off, withClaimsOnly (Studio\'s poll): local claims, the session still checked in the database', async () => {
    st.local = false
    const { signedInUser, withClaimsOnly } = await session()
    expect(await withClaimsOnly(() => signedInUser())).not.toBeNull()
    expect(getUser).not.toHaveBeenCalled()
    accessFor.mockResolvedValue(null)
    expect(await withClaimsOnly(() => signedInUser())).toBeNull()
  })
})
