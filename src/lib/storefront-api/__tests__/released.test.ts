import { afterEach, describe, expect, it, vi } from 'vitest'
import { closedHere, describeVersion } from '../released'

// The second lock (S5a·6b): an unreleased version is closed on production only; its openapi.json answers the one 404 there.
describe('closedHere / describeVersion', () => {
  afterEach(() => { vi.unstubAllEnvs() })
  it('closes 2027-01 on production only, never 2026-12', () => {
    expect(closedHere('2027-01', 'production')).toBe(true)
    expect(closedHere('2026-12', 'production')).toBe(false)
    for (const env of ['preview', 'development', undefined]) expect(closedHere('2027-01', env)).toBe(false)
  })
  it("answers an unreleased version's description with the one 404 on production, the description elsewhere", async () => {
    vi.stubEnv('VERCEL_ENV', 'production')
    let r = describeVersion('2027-01', () => ({ openapi: '3.1.0' }))
    expect(r.status).toBe(404)
    expect(await r.text()).toBe('{"error":"not_found"}')
    expect(r.headers.get('x-content-type-options')).toBe('nosniff')
    r = describeVersion('2026-12', () => ({ openapi: '3.1.0' }))
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ openapi: '3.1.0' })
    vi.stubEnv('VERCEL_ENV', 'preview')
    r = describeVersion('2027-01', () => ({ openapi: '3.1.0' }))
    expect(r.status).toBe(200)
    expect(r.headers.get('frrata-api-version')).toBe('2027-01')
  })
})
