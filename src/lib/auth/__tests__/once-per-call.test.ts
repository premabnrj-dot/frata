// oncePerCall (src/lib/auth/session.ts): inside one call each sign-in check runs once; outside a call, and in another
// call, it runs afresh (speed review of the Studio phase, MED-4; impact review: the memo wraps the auth door).
import { describe, expect, it, vi } from 'vitest'

const U = '0b0b0b0b-0000-4000-8000-000000000001'
const n = { getUser: 0, access: 0 }
vi.mock('@/lib/env', () => ({ AUTH_LOCAL_CLAIMS: false, VERCEL_ENV: '', E2E_FIXTURES: false }))
vi.mock('@/lib/supabase/server', () => ({
  createServerSupabase: async () => ({ auth: {
    getUser: async () => { n.getUser++; return { data: { user: { id: U } }, error: null } },
    getClaims: async () => ({ data: { claims: { sub: U, session_id: '11111111-2222-4333-8444-555555555555', role: 'authenticated' }, header: { alg: 'ES256', kid: 'k1' } } }),
  } }),
}))
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }))
vi.mock('@/lib/db/platform', () => ({ accessFor: vi.fn(async () => { n.access++; return { email: 'a@b.test', memberships: [] } }) }))
const { accessOf, oncePerCall, signedInUser } = await import('../session')

describe('oncePerCall', () => {
  it('inside a call: one Supabase check and one access query, however many ask', async () => {
    n.getUser = 0; n.access = 0
    await oncePerCall(async () => {
      await Promise.all([signedInUser(), signedInUser(), accessOf(U), accessOf(U)])
      await signedInUser()
    })
    expect(n).toEqual({ getUser: 1, access: 1 })
  })
  it('another person asked for in the same call reads nothing more and gets nothing', async () => {
    n.access = 0
    await oncePerCall(async () => {
      expect((await accessOf(U)).memberships).toEqual([])
      expect(await accessOf('0b0b0b0b-0000-4000-8000-000000000002')).toMatchObject({ memberships: [], staffRole: null })
    })
    expect(n.access).toBe(1)
  })
  it('outside a call, and in a second call, each ask is its own lookup (nothing outlives a call)', async () => {
    n.getUser = 0
    await signedInUser(); await signedInUser()
    expect(n.getUser).toBe(2)
    await oncePerCall(() => signedInUser()); await oncePerCall(() => signedInUser())
    expect(n.getUser).toBe(4)
  })
})
