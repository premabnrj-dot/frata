// The Storefront API's `policies` (2027-01, S5a·6): the store's five policy pages as data from the one rendering
// (policyDoc), facts keyed, own words as text runs, every run within its cap, the returns facts with the store's own
// refund promise, and nothing of the entry but the named pick (no cost: the sentinels).
import { describe, expect, it } from 'vitest'
import { policiesIn, policiesOut, sectionsOut, POLICIES_IN_KEYS, type PoliciesIn } from '../2027-01/policies-map'
import * as S from '../2027-01/schemas'
import { FACT_KEYS, renderPolicy, paragraphsOf } from '../../policies/render'
import { OWN_LIMITS } from '../../policies/own'
import { SENTINELS } from '../../../../scripts/cost-sentinels.mjs'
import { openApi as openApi2701 } from '../2027-01/openapi'
import { openApi as openApi2612 } from '../2026-12/openapi'

const inr = (p: number) => `₹${(p / 100).toLocaleString('en-IN')}`
const full: PoliciesIn = {
  shopName: 'Kesar Studio', legalName: 'Kesar Studio LLP', address: '14 Shanti Nagar, Indore 452009', supportEmail: 'hello@kesar.in', supportPhone: '9827041000',
  grievanceName: 'Meera Rathore', grievanceRole: 'Partner', grievanceEmail: 'care@kesar.in', grievancePhone: '9827041001',
  returnKind: 'refund_only', returnDays: 7, refundDays: { min: 5, max: 7 }, shippingFlat: 7900, freeShippingAbove: 199900, dispatchDays: 2, metroDays: 4, restDays: 7,
  codOn: true, codMax: 300000, codCharge: 4900, pricesIncludeGst: true, sells: ['women', 'ethnic'], countsVisits: false, zones: null, offersEkcode: false,
  overrides: {}, policyUpdatedAt: {},
}
const CHECKOUT = 'https://checkout.kesar.in'
const answer = (s: PoliciesIn) => S.Policies.parse(policiesOut(s, { checkout: CHECKOUT }, inr))
type Run = { kind: 'text'; text: string } | { kind: 'fact'; fact: string; text: string }
const words = (paras: Run[][]) => paras.map((p) => p.map((r) => r.text).join(''))
const page = (a: ReturnType<typeof answer>, kind: string) => a.policies.find((p) => p.kind === kind)!

describe('policies (2027-01)', () => {
  it('answers the five pages, each linked on the checkout address, following the settings', () => {
    const a = answer(full)
    expect(a.policies.map((p) => [p.kind, p.title, p.url, p.words, p.updatedAt])).toEqual([
      ['returns', 'Returns and exchanges', `${CHECKOUT}/policies/returns`, 'settings', null],
      ['shipping', 'Shipping', `${CHECKOUT}/policies/shipping`, 'settings', null],
      ['privacy', 'Privacy', `${CHECKOUT}/policies/privacy`, 'settings', null],
      ['terms', 'Terms of sale', `${CHECKOUT}/policies/terms`, 'settings', null],
      ['contact', 'Contact', `${CHECKOUT}/policies/contact`, 'settings', null],
    ])
  })
  it('the returns page as § Words, its facts keyed', () => {
    const r = page(answer(full), 'returns')
    expect(r.sections.map((s) => s.heading)).toEqual([null, 'Questions'])
    expect(words(r.sections[0]!.paragraphs as Run[][])).toEqual([
      'You can return an item within 7 days of delivery. Clothes, footwear and accessories must be unused, unwashed and with their tags.',
      'Write to hello@kesar.in with your order number. We collect the item from your address where the courier serves your PIN code.',
      'We send your refund within 5–7 working days of getting the item back. It goes the way you paid. Pay on delivery orders are refunded by UPI or bank transfer.',
      'Damaged, faulty or wrong items are always taken back, whatever the window.',
    ])
    expect(words(r.sections[1]!.paragraphs as Run[][])).toEqual(['Write to our grievance officer, Meera Rathore, at care@kesar.in.'])
    expect(r.sections[0]!.paragraphs[2]).toEqual([{ kind: 'text', text: 'We send your refund within ' }, { kind: 'fact', fact: 'refund_time', text: '5–7 working days' },
      { kind: 'text', text: ' of getting the item back. It goes the way you paid. Pay on delivery orders are refunded by UPI or bank transfer.' }])
    expect(r.sections[1]!.paragraphs[0]!.filter((x) => x.kind === 'fact').map((x) => 'fact' in x && x.fact)).toEqual(['grievance_officer', 'grievance_email'])
    expect(answer(full).returns).toEqual({ kind: 'refund_only', days: 7, refundWorkingDays: { min: 5, max: 7 } })
  })
  it('every fact the rendering can state is a key the schema knows', () => {
    for (const kind of ['returns', 'shipping', 'privacy', 'terms', 'contact'] as const)
      for (const p of paragraphsOf(renderPolicy(kind, { ...full, zones: [{ name: 'Metros', charge: 4900, freeAbove: 99900, daysMin: 2, daysMax: 4, codOn: true, codCharge: 2900, codMax: 200000 }] }, inr)).flat())
        if ('fact' in p) expect(FACT_KEYS).toContain(p.fact)
  })
  it('leaves a fact the store has not filled out of its paragraph, as the shopper’s page does', () => {
    const r = page(answer({ ...full, grievanceEmail: '' }), 'returns')
    expect(r.sections[1]!.paragraphs[0]).toEqual([{ kind: 'text', text: 'Write to our grievance officer, ' }, { kind: 'fact', fact: 'grievance_officer', text: 'Meera Rathore' }, { kind: 'text', text: ', at .' }])
  })
  it('own words: a # line is a heading, the rest text runs, characters never markup, with the date they were saved', () => {
    const at = '2026-11-28T10:00:00.000Z'
    const r = page(answer({ ...full, overrides: { returns: 'Our own words.\n\n# Sizes\n\nA <b>bold</b> line\nand the next' }, policyUpdatedAt: { returns: at } }), 'returns')
    expect(r.words).toBe('own')
    expect(r.updatedAt).toBe(at)
    expect(r.sections).toEqual([
      { heading: null, paragraphs: [[{ kind: 'text', text: 'Our own words.' }]] },
      { heading: 'Sizes', paragraphs: [[{ kind: 'text', text: 'A <b>bold</b> line\nand the next' }]] },
    ])
    expect(page(answer({ ...full, policyUpdatedAt: { returns: at } }), 'returns').updatedAt).toBeNull() // follows the settings: no date
  })
  it('clips an over-long fact to its cap, so the parse passes', () => {
    const t = page(answer({ ...full, address: 'x'.repeat(500) }), 'terms')
    const addr = t.sections.flatMap((s) => s.paragraphs.flat()).find((r) => r.kind === 'fact' && r.fact === 'registered_address')!
    expect(addr.text).toHaveLength(200)
    // Never half a character: a cut through an emoji moves before it.
    const emoji = page(answer({ ...full, address: 'x' + '😀'.repeat(150) }), 'terms').sections.flatMap((s) => s.paragraphs.flat()).find((r) => r.kind === 'fact' && r.fact === 'registered_address')!
    expect(emoji.text).toBe('x' + '😀'.repeat(99))
  })
  it('a heading is cut at 60 characters as own.ts counts them, an emoji one (S5a·6b; api-contract review MINOR 3)', () => {
    const [h] = sectionsOut([{ heading: '😀'.repeat(70), paragraphs: [[{ text: 'x' }]] }])
    expect([...h!.heading!]).toHaveLength(60)
    expect(h!.heading).toBe('😀'.repeat(60))
    expect(S.PolicySection.parse(h)).toEqual(h)
    // Own words with a 60-emoji heading (own.ts allows it) come through whole, never cut in half.
    const own = page(answer({ ...full, overrides: { terms: `Intro.\n\n# ${'😀'.repeat(60)}\n\nBody.` } }), 'terms')
    expect(own.sections[1]!.heading).toBe('😀'.repeat(60))
  })
  it('strips format characters from a store’s facts, keeping ZWNJ and ZWJ (security review LOW-2)', () => {
    const t = page(answer({ ...full, legalName: 'Kesar\u202E Studio\u200B LLP', address: 'क्\u200Dष 14\u200C Nagar\u2066' }), 'terms')
    const runs = t.sections.flatMap((s) => s.paragraphs.flat())
    const addr = runs.find((r) => r.kind === 'fact' && r.fact === 'registered_address')!
    expect(addr.text).toBe('क्\u200Dष 14\u200C Nagar')
    expect(runs.some((r) => /[\u202E\u200B\u2066]/.test(r.text))).toBe(false)
  })
  it('no refund offered → refundWorkingDays null, never 0', () => {
    expect(answer({ ...full, returnKind: 'exchange_only' }).returns).toEqual({ kind: 'exchange_only', days: 7, refundWorkingDays: null })
    expect(answer({ ...full, returnKind: 'none' }).returns.refundWorkingDays).toBeNull()
    expect(answer({ ...full, returnKind: 'exchange_or_refund', refundDays: { min: 7, max: 10 } }).returns.refundWorkingDays).toEqual({ min: 7, max: 10 })
  })
  it('a shipping page with 50 zones keeps every zone: paragraphs past 40 continue in a section with no heading', () => {
    const zones = Array.from({ length: 50 }, (_, i) => ({ name: `Zone ${i + 1}`, charge: 4900, freeAbove: 99900, daysMin: 2, daysMax: 4, codOn: true, codCharge: 2900, codMax: 200000 }))
    const s = page(answer({ ...full, zones }), 'shipping')
    expect(s.sections.map((x) => [x.heading, x.paragraphs.length])).toEqual([[null, 40], [null, 12]])
    expect(s.sections.flatMap((x) => x.paragraphs).filter((p) => p.some((r) => r.kind === 'fact' && r.fact === 'delivery_zone'))).toHaveLength(50)
  })
  it('caps runs at 20 a paragraph and sections at 30', () => {
    const para = Array.from({ length: 30 }, (_, i) => (i % 2 ? { text: ' and ' } : { fact: 'care_email' as const, value: `a${i}@k.in` }))
    const out = sectionsOut(Array.from({ length: 35 }, () => ({ heading: 'H', paragraphs: [para] })))
    expect(out).toHaveLength(30)
    expect(out[0]!.paragraphs[0]).toHaveLength(20)
  })
  it('never answers a field it was not given by name: a planted cost is not in the answer', () => {
    const planted = { ...full, shipCostReturn: 12345, codFee: 4242 } as PoliciesIn
    const body = JSON.stringify(answer(policiesIn(planted)))
    for (const k of SENTINELS) expect(body).not.toContain(k)
    expect(body).not.toContain('12345')
    expect(Object.keys(policiesIn(planted)).sort()).toEqual([...POLICIES_IN_KEYS].sort())
  })
  it('is 2027-01’s own: its description has the path (key and header), 2026-12’s does not', () => {
    const p27 = Object.keys(openApi2701().paths), p26 = Object.keys(openApi2612().paths)
    expect(p27).toEqual(expect.arrayContaining(['/k/{key}/policies', '/policies']))
    expect(p26.some((p) => p.includes('policies'))).toBe(false)
    expect(p27.filter((p) => !p.includes('policies')).sort()).toEqual([...p26].sort())
    expect(JSON.stringify(openApi2701())).toContain('Null when it offers no refunds.')
  })
  it('pins what it reads of the store entry', () => {
    expect([...POLICIES_IN_KEYS]).toEqual(['shopName', 'legalName', 'address', 'supportEmail', 'supportPhone', 'grievanceName', 'grievanceRole', 'grievanceEmail',
      'grievancePhone', 'returnKind', 'returnDays', 'refundDays', 'shippingFlat', 'freeShippingAbove', 'dispatchDays', 'metroDays', 'restDays', 'codOn',
      'codMax', 'codCharge', 'pricesIncludeGst', 'sells', 'countsVisits', 'zones', 'offersEkcode', 'overrides', 'policyUpdatedAt'])
  })
  it('the largest allowed answer stays far under the cache’s 2 MB (speed review LOW 2): five pages of own words at the cap', () => {
    // The worst bytes a character costs in JSON: a three-byte character (Devanagari) where the cap counts one.
    const big = (n: number) => {
      const paras: string[] = []
      for (let s = 0; s < OWN_LIMITS.sections; s++) { paras.push(`# ${'ह'.repeat(OWN_LIMITS.heading)}`); for (let p = 0; p < OWN_LIMITS.paragraphs; p++) paras.push('ह'.repeat(n)) }
      return paras.join('\n\n').slice(0, OWN_LIMITS.chars)
    }
    const words = Object.fromEntries(['returns', 'shipping', 'privacy', 'terms', 'contact'].map((k) => [k, big(OWN_LIMITS.chars)]))
    const ownBytes = Buffer.byteLength(JSON.stringify(answer({ ...full, overrides: words, policyUpdatedAt: {} })))
    // And many short paragraphs (the most runs and the most JSON per character).
    const many = Object.fromEntries(['returns', 'shipping', 'privacy', 'terms', 'contact'].map((k) => [k, big(1)]))
    const manyBytes = Buffer.byteLength(JSON.stringify(answer({ ...full, overrides: many })))
    // Written from the settings, with every fact at its column's length and 50 zones.
    const zones = Array.from({ length: 50 }, (_, i) => ({ name: `Z${i}`.padEnd(60, 'z'), charge: 4900, freeAbove: 99900, daysMin: 2, daysMax: 4, codOn: true, codCharge: 2900, codMax: 200000 }))
    const settingsBytes = Buffer.byteLength(JSON.stringify(answer({ ...full, legalName: 'L'.repeat(200), address: 'A'.repeat(500), grievanceName: 'G'.repeat(200), supportEmail: `${'e'.repeat(190)}@k.in`, grievanceEmail: `${'g'.repeat(190)}@k.in`, zones })))
    console.log(`policies worst case: own words ${ownBytes} B, short paragraphs ${manyBytes} B, from settings ${settingsBytes} B`)
    expect(Math.max(ownBytes, manyBytes)).toBeLessThan(1_000_000)
    expect(settingsBytes).toBeLessThan(100_000)
  })
})
