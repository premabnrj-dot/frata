import { beforeEach, describe, expect, it, vi } from 'vitest'

// Admin Today's "new in this deploy" source (S7a·17): the body that was theme_new in today.ts, moved line for line.
// The test imports no theme code (the gate fences it): the build's versions are whatever the source answers with no rows.
let rows: Array<{ key: string; version: string }> = []
vi.mock('@/lib/db/admin', () => ({ adminDb: () => ({ select: () => ({ from: async () => rows }) }) }))

const staff = { ok: true as const, userId: 'aaaaaaaa-0000-0000-0000-0000000000ff', email: 'int@frata.test', role: 'admin' as const, sessionId: '00000000-0000-4000-8000-000000000000', confirmedAt: new Date() }

describe('themeNewItems', () => {
  beforeEach(() => { rows = [] })
  it('lists every version in the build that has no row yet, linked to its Admin page', async () => {
    const { themeNewItems } = await import('../theme-today')
    const items = await themeNewItems(staff)
    expect(items.length).toBeGreaterThan(0)
    for (const i of items) {
      const [key, version] = i.key.split('@')
      expect(i).toMatchObject({ kind: 'theme_new', since: null, href: `/admin/themes/${key}/${version}`, line: 'Add pilot stores, then release it' })
      expect(i.title).toMatch(/ is new in this deploy$/)
      expect(i.action).toMatch(/^Open /)
    }
    expect(new Set(items.map((i) => i.key)).size).toBe(items.length)
  })
  it('skips a version that has a row', async () => {
    const { themeNewItems } = await import('../theme-today')
    const all = (await themeNewItems(staff)).map((i) => i.key)
    const [key, version] = all[0]!.split('@')
    rows = [{ key: key!, version: version! }]
    expect((await themeNewItems(staff)).map((i) => i.key)).toEqual(all.slice(1))
  })
})
