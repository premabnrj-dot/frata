// AUTH_LOCAL_CLAIMS (src/lib/env.ts; owner 2026-11-29: the ES256 key is the current one): the sign-in is checked on our
// side unless the setting is off, false or 0 in any case (security review LOW2): the rollback that asks Supabase's
// getUser() as well for one release.
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const read = async (value: string | undefined) => {
  vi.resetModules()
  if (value === undefined) delete process.env.AUTH_LOCAL_CLAIMS
  else process.env.AUTH_LOCAL_CLAIMS = value
  return (await import('@/lib/env')).AUTH_LOCAL_CLAIMS
}
afterEach(() => { delete process.env.AUTH_LOCAL_CLAIMS })

describe('AUTH_LOCAL_CLAIMS', () => {
  it('unset, empty, on, 1, true: on', async () => {
    for (const v of [undefined, '', '1', 'on', 'true', 'ON']) expect(await read(v)).toBe(true)
  })
  it('off, false or 0, any case, spaces around: the rollback', async () => {
    for (const v of ['off', 'OFF', ' Off ', 'false', 'FALSE', '0']) expect(await read(v)).toBe(false)
  })
})
