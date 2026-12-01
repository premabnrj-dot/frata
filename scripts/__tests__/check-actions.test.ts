import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// check:actions holds a public entry point to exactly its named exports (O1·7, security review 2026-11-23).
describe('check:actions exact exports', async () => {
  const { exactExportProblems, exportedNames } = await import('../check-actions.mjs')
  const FILE = 'src/app/start/check-address-open.ts'
  const real = readFileSync(FILE, 'utf8')

  it('the anonymous address check passes as it is', () => {
    expect(exactExportProblems(FILE, real)).toEqual([])
  })
  it('a second export planted in it fails the gate, in any form', () => {
    for (const plant of [
      'export async function peek(s: string) { return s }',
      'export const peek = async () => 1',
      'const peek = 1\nexport { peek }',
      "export * from '@/lib/db/platform'",
      'export default async function () {}',
    ]) expect(exactExportProblems(FILE, `${real}\n${plant}\n`).join('\n'), plant).toMatch(/exports .*holds exactly checkAddressOpen/)
  })
  it('an export named only in a comment is not one', () => {
    expect(exportedNames('// export async function peek() {}\n/* export const x = 1 */')).toEqual([])
  })
  it('losing its one export is said too', () => {
    expect(exactExportProblems(FILE, real.replace('export async function checkAddressOpen', 'async function checkAddressOpen')).join('\n')).toMatch(/no longer exports checkAddressOpen/)
  })
})

// check:actions WHOLE_FORMS (security review 2026-11-30 MED-1): a whole-form save takes `store: string` first and hands it on.
describe('check:actions whole-form saves name their store', async () => {
  const { wholeFormProblems, WHOLE_FORMS } = await import('../check-actions.mjs')
  const FILE = 'src/app/(console)/console/settings/online-payments/actions.ts'
  const real = readFileSync(FILE, 'utf8')

  it('every listed save passes as it is', () => {
    for (const file of Object.keys(WHOLE_FORMS)) expect(wholeFormProblems(file, readFileSync(file, 'utf8')), file).toEqual([])
  })
  it('a save that no longer takes the store first fails', () => {
    const planted = real.replace('export async function disconnectRazorpay(store: string)', 'export async function disconnectRazorpay()')
    expect(planted).not.toBe(real)
    expect(wholeFormProblems(FILE, planted).join('\n')).toMatch(/disconnectRazorpay must take `store: string` first/)
  })
  it('a save that takes the store but never hands it on fails, and a store named only in a comment is not one', () => {
    const planted = real.replace("{ action: 'payments.disconnect', store }", "{ action: 'payments.disconnect' /* store */ }")
    expect(planted).not.toBe(real)
    expect(wholeFormProblems(FILE, planted).join('\n')).toMatch(/disconnectRazorpay takes `store` but never hands it on/)
  })
  it('a listed save that is gone is said', () => {
    expect(wholeFormProblems(FILE, real, ['connectStripe']).join('\n')).toMatch(/connectStripe is gone/)
  })
})
