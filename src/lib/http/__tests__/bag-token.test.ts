// A bag token (speed 2·7; security review M6): only one this server issued for this shop counts as a bag; one made up,
// altered or another shop's counts nothing, and a request without one gets a new one on its reply (counted from the
// next). The bag's bucket is always inside its network's, never instead of it.
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
process.env.PAYMENT_KEYS_SECRET = 'bag-token-test-only'
const jar = new Map<string, string>()
vi.mock('next/headers', () => ({ cookies: async () => ({ get: (n: string) => (jar.has(n) ? { name: n, value: jar.get(n)! } : undefined), set: (n: string, v: string, o: object) => { jar.set(n, v); sets.push(o) } }) }))
const sets: object[] = []
const { bagIdOf, bagOf } = await import('../bag-token')
const { networkCounts } = await import('../shop-api')
const { LIMITS } = await import('@/lib/db/rate-limit')

describe('bag tokens', () => {
  it('issues one when there is none, then reads it back; nothing else counts', async () => {
    expect(await bagOf('shop-a')).toBeNull() // none yet: one is set, nothing counted this time
    expect(jar.size).toBe(1)
    expect(sets[0]).toMatchObject({ httpOnly: true, sameSite: 'lax', path: '/' })
    const [value] = [...jar.values()]
    const id = await bagOf('shop-a')
    expect(id).toMatch(/^[A-Za-z0-9_-]{22}$/)
    expect(jar.size).toBe(1) // not reissued
    expect(bagIdOf('shop-b', value)).toBeNull() // another shop's
    expect(bagIdOf('shop-a', `${id}.${'A'.repeat(22)}`)).toBeNull() // made up
    expect(bagIdOf('shop-a', `${'B'.repeat(22)}.${value!.split('.')[1]}`)).toBeNull() // someone else's signature
    expect(bagIdOf('shop-a', 'nonsense')).toBeNull()
    expect(bagIdOf('shop-a', undefined)).toBeNull()
  })
  it('the bag counts only inside its network, and its /48 when it has one', () => {
    const l = { network: LIMITS.placeOrderIp, site: LIMITS.placeOrderSite, bag: LIMITS.placeOrderBag }
    expect(networkCounts('t', '203.0.113.9', null, l)).toEqual([{ limit: LIMITS.placeOrderIp, subject: 't:203.0.113.9' }])
    expect(networkCounts('t', '203.0.113.9', 'b', l)).toEqual([{ limit: LIMITS.placeOrderIp, subject: 't:203.0.113.9' }, { limit: LIMITS.placeOrderBag, subject: 't:b', when: [0] }])
    expect(networkCounts('t', '2401:4900:1c2a:7f00::/64', 'b', l)).toEqual([
      { limit: LIMITS.placeOrderIp, subject: 't:2401:4900:1c2a:7f00::/64' },
      { limit: LIMITS.placeOrderSite, subject: 't:2401:4900:1c2a::/48', when: [0] },
      { limit: LIMITS.placeOrderBag, subject: 't:b', when: [0, 1] },
    ])
  })
})
