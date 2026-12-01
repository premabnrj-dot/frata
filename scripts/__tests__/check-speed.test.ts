import { describe, expect, it } from 'vitest'

// check:speed's judgement (scripts/check-speed.mjs): over a pin fails, under a pin is a note, unpinned or unmeasured fails.
describe('check:speed', async () => {
  const { compare } = await import('../check-speed.mjs')
  const pins = { pages: { 'console/Home': { stmts: 20, tx: 5, auth: 1 } }, actions: { 'console: confirm an order': { stmts: 9, tx: 3, auth: 1 } } }
  const action = { 'console: confirm an order': { stmts: 9, tx: 3, auth: 1 } }
  const run = (home: Partial<{ stmts: number; tx: number; auth: number }> = {}, extra: Record<string, unknown> = {}) => ({
    pages: { 'console/Home': { stmts: 20, tx: 5, auth: 1, ...home }, ...extra },
    actions: action,
  })
  it('passes at the pins', () => { expect(compare(run(), pins).failed).toBe(false) })
  it('fails one extra statement, one extra transaction, one extra Auth call, each naming the number and the pin', () => {
    for (const [f, label] of [['stmts', 'statements'], ['tx', 'transactions'], ['auth', 'Auth calls']] as const) {
      const pinned = pins.pages['console/Home'][f]
      const v = compare(run({ [f]: pinned + 1 }), pins)
      expect(v.failed).toBe(true)
      expect(v.lines.join('\n')).toContain(`"console/Home": ${pinned + 1} ${label}, pinned ${pinned}`)
    }
  })
  it('notes a number under its pin without failing', () => {
    const v = compare(run({ stmts: 12 }), pins)
    expect(v.failed).toBe(false)
    expect(v.lines.join('\n')).toMatch(/under their pin/)
  })
  it('fails a page with no pin and a pinned page that was not measured; a section not run is not judged', () => {
    expect(compare(run({}, { 'console/New': { stmts: 1, tx: 1, auth: 0 } }), pins).lines.join('\n')).toContain('"console/New" has no pin')
    expect(compare({ pages: {}, actions: action }, pins).failed).toBe(false)
    expect(compare({ pages: { 'console/Other': { stmts: 1, tx: 1, auth: 0 } }, actions: {} }, pins).lines.join('\n')).toContain('"console/Home" is pinned but was not measured')
  })
  it('fails an action that could not be measured', () => {
    expect(compare({ pages: {}, actions: { 'console: confirm an order': { err: 'no button' } } }, pins).failed).toBe(true)
  })
})
