import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// check:tenant's line that Admin gets no grant on checkout_design or brand_proposals (S5a·2b, tenancy audit LOW 1).
describe('no frata_admin grant on the checkout design or a waiting brand change', async () => {
  const { adminBrandGrantProblems } = await import('../lib/admin-brand-grants.mjs')
  const migrations = readdirSync('drizzle').filter((f) => f.endsWith('.sql'))
    .map((f) => readFileSync(join('drizzle', f), 'utf8').split(/\r?\n/).filter((l) => !l.trim().startsWith('--')).join('\n')).join('\n').toLowerCase()

  it('the migrations as they stand pass', () => {
    expect(adminBrandGrantProblems(migrations)).toEqual([])
  })
  it('a planted grant fails, in any form', () => {
    for (const plant of [
      'grant select on checkout_design to frata_admin;',
      'grant select (header, trust) on checkout_design to frata_admin;',
      'grant select on table public.brand_proposals to frata_app, frata_admin;',
      'grant all on brand_proposals to frata_admin;',
      'grant update (decision) on brand_proposals to frata_admin, frata_builder;',
    ]) expect(adminBrandGrantProblems(`${migrations}\n${plant}\n`), plant).toHaveLength(1)
  })
  it('another table, or another role, is not this line’s business', () => {
    expect(adminBrandGrantProblems('grant select on checkout_designs_x to frata_admin;\ngrant select (site_links) on checkout_design to frata_builder;')).toEqual([])
  })
})
