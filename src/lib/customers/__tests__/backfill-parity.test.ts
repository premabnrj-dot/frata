// The backfill script restates placedSql as text (a .mjs script can't import TypeScript); this pins the two together.
import { PgDialect } from 'drizzle-orm/pg-core'
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

describe('the backfill counts an order as placed exactly as placedSql does', () => {
  it('says the same thing', async () => {
    const { placedSql } = await import('@/lib/db/order-predicates')
    const { PLACED_SQL } = await import('../../../../scripts/backfill-customers.mjs')
    const norm = (s: string) => s.replace(/\s+/g, ' ').trim()
    expect(norm(new PgDialect().sqlToQuery(placedSql('o')).sql)).toBe(norm(PLACED_SQL))
  })
})
