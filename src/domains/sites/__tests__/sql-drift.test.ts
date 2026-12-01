import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CHECKS_MAX_BYTES, DAILY_CAP, DEPLOYMENT_CAUSES, HOST_TEAM_ROLES, SELECTION_KINDS, STALE_AFTER_MINUTES } from '../state'

// The sites definers (drizzle/0205_sites_access.sql) restate the pure rules in SQL, and the generated tables
// (drizzle/0204_sites.sql) their lists; these pin that each number and list is the same one. A change to state.ts fails
// here until a migration follows.
const access = readFileSync(join(process.cwd(), 'drizzle/0205_sites_access.sql'), 'utf8')
const tables = readFileSync(join(process.cwd(), 'drizzle/0204_sites.sql'), 'utf8')
const engine = readFileSync(join(process.cwd(), 'src/domains/sites/state.ts'), 'utf8')
const list = (xs: readonly string[]) => `(${xs.map((x) => `'${x}'`).join(',')})`

describe('the SQL keeps the engine’s numbers', () => {
  it('stale after the same minutes, from the same moment, in the engine, the mirror and the request', () => {
    // The engine measures from the build's start, else the push, else the request (security review LOW-4, 2026-12-01);
    // the request's in-flight rows have no build start, so it measures from the push, else the request.
    expect(engine).toContain('const since = (t.buildingAt ?? t.pushedAt ?? t.createdAt).getTime()')
    expect(access).toContain(`coalesce(p_building, p_pushed, p_created) > interval '${STALE_AFTER_MINUTES} minutes' then 'stale'`)
    expect(access).toContain(`coalesce(d.pushed_at, d.created_at) < now() - interval '${STALE_AFTER_MINUTES} minutes'`)
  })
  it('the daily cap', () => expect(access).toContain(`interval '24 hours') >= ${DAILY_CAP} then`))
  it('the checks cap', () => {
    expect(access).toContain(`octet_length(p_checks::text) > ${CHECKS_MAX_BYTES}`)
    expect(tables).toContain(`::text) <= ${CHECKS_MAX_BYTES}`)
  })
  it('the lists', () => {
    expect(tables).toContain(`"cause" in ${list(DEPLOYMENT_CAUSES)}`)
    expect(tables).toContain(`"kind" in ${list(SELECTION_KINDS)}`)
    expect(tables).toContain(`"role" in ${list(HOST_TEAM_ROLES)}`)
  })
})
