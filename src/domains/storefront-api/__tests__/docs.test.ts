// The developer docs name a version only once it is released (S5a·5): they read CURRENT_API_VERSION, which is always a
// released version, and no page, guide or llms.txt line names a version that VERSION_RELEASED has not dated (2027-01
// until S5a·14), so a shape that can still change is never announced.
import { describe, expect, it } from 'vitest'
import { GUIDES, llmsTxt, referencePages } from '../docs'
import { API_VERSIONS, CURRENT_API_VERSION } from '../versions'
import { VERSION_RELEASED } from '../admin-view'

describe('the docs and versions (S5a·5)', () => {
  it('the current version is a released one', () => {
    expect(VERSION_RELEASED[CURRENT_API_VERSION]).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })
  it('never name a version that is not released', () => {
    const all = JSON.stringify({ guides: GUIDES, ref: referencePages(), llms: llmsTxt() })
    for (const v of API_VERSIONS) if (!VERSION_RELEASED[v]) expect(all, v).not.toContain(v)
    expect(all).toContain(`/${CURRENT_API_VERSION}/`)
  })
  it('every reference page’s address is under the current version', () => {
    const ref = referencePages()
    expect(ref.length).toBeGreaterThan(10)
    for (const r of ref) expect(r.path.startsWith(`/${CURRENT_API_VERSION}/`), r.path).toBe(true)
  })
})
