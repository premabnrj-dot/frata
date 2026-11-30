// withinLimits on a real Postgres (skipped unless INT_DB_HOST is set, as in CI): several buckets counted in ONE statement
// (speed 2·5), each exactly as withinLimit counts it, and a bucket counted only once those it depends on were within —
// so a try the network refuses counts no phone, and a token is never counted past its network's ceiling (security
// review M6). Two at once never both slip under a limit. uncountAll gives tries back, never below zero.
import { describe, expect, it } from 'vitest'

const host = process.env.INT_DB_HOST
const dbName = process.env.INT_DB_NAME ?? 'frata_proof'
const pass = process.env.INT_DB_PASSWORD ?? 'x'

describe.skipIf(!host)('withinLimits', () => {
  it('counts in one statement, in order, each only past the buckets it depends on', async () => {
    process.env.DATABASE_URL = `postgresql://frata_app:${pass}@${host}/${dbName}`
    const { withinLimits, withinLimit, uncountAll } = await import('@/lib/db/rate-limit')
    const s = `int-limits-${Date.now()}`
    const net = { action: `int_net:${s}`, max: 2, windowSeconds: 3600 }
    const bag = { action: `int_bag:${s}`, max: 1, windowSeconds: 3600 }
    const phone = { action: `int_phone:${s}`, max: 5, windowSeconds: 3600 }
    const now = new Date()
    const counts = (b: string) => [{ limit: net, subject: 'n' }, { limit: bag, subject: b, when: [0] }, { limit: phone, subject: 'p', when: [0, 1] }]

    expect(await withinLimits(counts('b1'), now)).toEqual([true, true, true])
    // The bag over its own: the phone (depending on it) is not counted.
    expect(await withinLimits(counts('b1'), now)).toEqual([true, false, null])
    // The network over: nothing behind it is counted, whatever the token.
    expect(await withinLimits(counts('b2'), now)).toEqual([false, null, null])
    // The counts as withinLimit reads them: net 3, b1 2, b2 0 (never counted), phone 1.
    expect(await withinLimit(bag, 'b2', now)).toBe(true)
    expect(await withinLimit(phone, 'p', now)).toBe(true) // 2 of 5
    expect(await withinLimit(net, 'n', now)).toBe(false) // 4 of 2

    // Given back once each, never below zero.
    await uncountAll([{ limit: net, subject: 'n' }, { limit: bag, subject: 'b-never' }], now)
    expect(await withinLimits([{ limit: net, subject: 'n' }], now)).toEqual([false]) // 4 − 1 + 1 = 4
    expect(await withinLimits([{ limit: bag, subject: 'b-never' }], now)).toEqual([true])

    // Ten tries at once against a limit of 2 on a fresh bucket: exactly two are within.
    const race = { action: `int_race:${s}`, max: 2, windowSeconds: 3600 }
    const all = await Promise.all(Array.from({ length: 10 }, () => withinLimits([{ limit: race, subject: 'x' }, { limit: phone, subject: 'race', when: [0] }], now)))
    expect(all.filter((r) => r[0] === true).length).toBe(2)
    expect(all.filter((r) => r[1] === true).length).toBe(2)

    // One bucket twice is a bug in the caller, refused before anything is sent.
    await expect(withinLimits([{ limit: net, subject: 'n' }, { limit: net, subject: 'N ' }], now)).rejects.toThrow(/twice/)
  })
})
