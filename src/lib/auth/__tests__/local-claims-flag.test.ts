// AUTH_LOCAL_CLAIMS (src/lib/env.ts; owner 2026-11-29: the ES256 key is the current one): the sign-in is checked on our
// side unless the setting is exactly `off`, the rollback that asks Supabase's getUser() as well for one release.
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
  it('unset, empty or anything but off: on', async () => {
    for (const v of [undefined, '', '1', 'on', 'OFF ']) expect(await read(v)).toBe(true)
  })
  it('off: the rollback', async () => {
    expect(await read('off')).toBe(false)
  })
})
