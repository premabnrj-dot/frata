import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

// Settings › Store details (C1b·4): the page reads the owner-only lock for a section only when that section is a page a
// partner may ask about (page.tsx gates ownerOnlyFacts on ASK_PAGES). Every section the saves lock must be one of them,
// or the page would draw an input the save refuses. Store details is (What you sell).
describe('the Settings pages compute the lock for every section the saves lock', async () => {
  const { OWNER_ONLY_SECTIONS } = await import('../save-locks')
  const { ASK_PAGES, lockOf, lockedFor } = await import('@/domains/settings/owner-only')
  it('each locked section is an Ask the owner page', () => {
    for (const k of OWNER_ONLY_SECTIONS) expect(ASK_PAGES as readonly string[]).toContain(k)
    expect(OWNER_ONLY_SECTIONS).toContain('store')
  })
  it('a partner after handover is locked out of What you sell only', () => {
    expect(lockOf(lockedFor('partner', true, false), 'store')).toEqual({ whole: false, fields: ['sells'] })
  })
})

// The warn line's count: the store's products whose type is one of a pack's own starting charts (One size is every
// store's, so it never counts).
describe('chartUse', async () => {
  const { chartUse } = await import('@/domains/catalogue/starting-charts')
  it('counts by the pack’s chart names, never One size', () => {
    const use = { 'Kurta set · Women': 12, 'Kids': 3, 'One size': 40, 'Sarees': 5 }
    expect(chartUse(['women', 'ethnic', 'kids', 'beauty', 'toys'], use)).toEqual({ women: 12, ethnic: 12, kids: 3, beauty: 0, toys: 0 })
  })
})
