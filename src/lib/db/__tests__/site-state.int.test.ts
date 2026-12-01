// THE PARITY TEST: app_site_deployment_state (drizzle/0205_sites_access.sql) against deploymentState()
// (src/domains/sites/state.ts) on the same generated times, on a real Postgres migrated by scripts/verify/tenancy.sh.
// Skipped unless INT_DB_HOST is set (CI sets it). It reads no table.
import { describe, expect, it } from 'vitest'
import { deploymentState, type DeploymentTimes } from '@/domains/sites/state'

const host = process.env.INT_DB_HOST
const dbName = process.env.INT_DB_NAME ?? 'frata_proof'
const pass = process.env.INT_DB_PASSWORD ?? 'x'

/** A small seeded generator, so a failure names a case that comes back on the next run. */
function rng(seed: number) { return () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31) }

describe.skipIf(!host)('app_site_deployment_state matches deploymentState()', () => {
  it('on 500 generated rows', async () => {
    const postgres = (await import('postgres')).default
    const sql = postgres(`postgresql://frata_app:${pass}@${host}/${dbName}`, { max: 1, prepare: false })
    try {
      const now = new Date('2026-12-01T10:00:00Z')
      const r = rng(11)
      // minutes ago, around the 15-minute edge
      const ago = () => new Date(now.getTime() - Math.floor(r() * 40) * 60_000 - (r() < 0.2 ? 1 : 0))
      const maybe = (odds: number) => (r() < odds ? ago() : null)
      const seen = new Set<string>()
      for (let i = 0; i < 500; i++) {
        const t: DeploymentTimes = { createdAt: ago(), pushedAt: maybe(0.5), buildingAt: maybe(0.5), readyAt: maybe(0.15), failedAt: maybe(0.1), canceledAt: maybe(0.1) }
        const hasLater = r() < 0.3
        const [row] = await sql<{ s: string }[]>`select app_site_deployment_state(${t.createdAt}, ${t.pushedAt}, ${t.buildingAt}, ${t.readyAt}, ${t.failedAt},
          ${t.canceledAt}, ${hasLater}, ${now}) as s`
        const want = deploymentState(t, hasLater, now)
        seen.add(want)
        expect({ i, s: row!.s }).toEqual({ i, s: want })
      }
      expect([...seen].sort()).toEqual(['building', 'canceled', 'failed', 'ready', 'requested', 'stale', 'superseded'])
    } finally {
      await sql.end()
    }
  })
})
