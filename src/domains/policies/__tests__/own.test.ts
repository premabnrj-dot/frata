import { describe, expect, it } from 'vitest'
import { cleanOwnWords, OWN_LIMITS, ownProblem, ownSections } from '../own'
import { policyDoc } from '../doc'
import { renderPolicy, type PolicyFacts } from '../render'

// S5a·3: the owner's own words as sections (plan § S5a·3 item 2).
const plain = (body: string) => ownSections(body).map((s) => ({ heading: s.heading, paragraphs: s.paragraphs.map((p) => p.map((x) => ('text' in x ? x.text : '')).join('')) }))

describe('ownSections', () => {
  it('"# Sizes" is a heading; "#Sizes" a paragraph; a 61-character heading a paragraph', () => {
    expect(plain('Intro.\n\n# Sizes\n\nWe make S to XL.')).toEqual([{ heading: null, paragraphs: ['Intro.'] }, { heading: 'Sizes', paragraphs: ['We make S to XL.'] }])
    expect(plain('#Sizes\n\nText.')).toEqual([{ heading: null, paragraphs: ['#Sizes', 'Text.'] }])
    expect(plain(`# ${'x'.repeat(61)}`)).toEqual([{ heading: null, paragraphs: [`# ${'x'.repeat(61)}`] }])
    expect(plain(`# ${'x'.repeat(60)}`)).toEqual([{ heading: 'x'.repeat(60), paragraphs: [] }])
  })
  it('a page that starts with a heading has no untitled section; a heading line inside a paragraph stays text', () => {
    expect(plain('# Returns\n\nWithin 7 days.')).toEqual([{ heading: 'Returns', paragraphs: ['Within 7 days.'] }])
    expect(plain('# Returns\nWithin 7 days.')).toEqual([{ heading: null, paragraphs: ['# Returns\nWithin 7 days.'] }])
  })
  it('<script> stays text; a single newline stays inside its paragraph; a line of spaces is blank', () => {
    expect(plain('<script>alert(1)</script>')).toEqual([{ heading: null, paragraphs: ['<script>alert(1)</script>'] }])
    expect(plain('Line one\nline two\n   \nNext')).toEqual([{ heading: null, paragraphs: ['Line one\nline two', 'Next'] }])
    expect(plain('a\r\n\r\nb')).toEqual([{ heading: null, paragraphs: ['a', 'b'] }])
  })
  it('a U+202E and a U+200B are removed while a ZWJ and a ZWNJ stay; NFC', () => {
    expect(cleanOwnWords('a‮b​c‍d‌e\u0007')).toBe('abc‍d‌e')
    expect(cleanOwnWords('é')).toBe('é')
    expect(plain('x‮y')).toEqual([{ heading: null, paragraphs: ['xy'] }])
  })
  it('U+2028 and U+2029 become a newline, so a "# " line before one is still a heading', () => {
    expect(cleanOwnWords('# Sizes\u2028S M L\u2029More')).toBe('# Sizes\nS M L\nMore')
    expect(ownSections('# Sizes\u2029\u2029S M L')[0]!.heading).toBe('Sizes')
  })
  it('31 sections are capped at 30, 41 paragraphs at 40, and the body at 20,000 characters', () => {
    expect(ownSections(Array.from({ length: 31 }, (_, i) => `# H${i}\n\nP${i}`).join('\n\n'))).toHaveLength(OWN_LIMITS.sections)
    expect(ownSections(Array.from({ length: 41 }, (_, i) => `P${i}`).join('\n\n'))[0]!.paragraphs).toHaveLength(OWN_LIMITS.paragraphs)
    const long = ownSections('x'.repeat(20_001))[0]!.paragraphs[0]![0]!
    expect('text' in long && long.text.length).toBe(OWN_LIMITS.chars)
  })
  it('nothing but blank lines is no section', () => {
    expect(ownSections('\n\n   \n')).toEqual([])
  })
})

describe('policyDoc: one value for the page, the preview and the API', () => {
  const f = { shopName: 'Kesar Studio', legalName: 'Kesar Studio LLP', address: 'Indore', supportEmail: 'hello@kesar.in', supportPhone: '9827041000',
    grievanceName: 'Riya Mehta', grievanceRole: '', grievanceEmail: 'care@kesar.in', grievancePhone: '9827041001', returnKind: 'refund_only', returnDays: 7,
    refundDays: { min: 5, max: 7 }, shippingFlat: 0, freeShippingAbove: 0, dispatchDays: 2, metroDays: 4, restDays: 7, codOn: false, codMax: 0, codCharge: 0,
    pricesIncludeGst: true, sells: ['women'] } satisfies PolicyFacts
  const inr = (p: number) => `₹${p / 100}`
  it('follows the settings with no date; own words carry the override’s date; blank is not own', () => {
    expect(policyDoc('returns', f, null, inr, '2026-11-20T00:00:00.000Z')).toEqual({ words: 'settings', sections: renderPolicy('returns', f, inr), updatedAt: null })
    expect(policyDoc('returns', f, '   ', inr)).toMatchObject({ words: 'settings', updatedAt: null })
    expect(policyDoc('returns', f, '# Sizes\n\nOurs.', inr, '2026-11-20T00:00:00.000Z')).toEqual({ words: 'own', sections: ownSections('# Sizes\n\nOurs.'), updatedAt: '2026-11-20T00:00:00.000Z' })
  })
})

describe('ownProblem: what a save refuses (S5a·4)', () => {
  const heads = (n: number) => Array.from({ length: n }, (_, i) => `# H${i}`).join('\n\n')
  it('over the cap, over 30 sections, a heading over 60 characters; otherwise nothing', () => {
    expect(ownProblem('x'.repeat(20_001))).toBe('Too long. Keep it to 20,000 characters.')
    expect(ownProblem(heads(31))).toBe('You have more than 30 sections. Join some under one heading.')
    expect(ownProblem(heads(30))).toBeNull()
    expect(ownProblem(`Intro\n\n${heads(30)}`)).toBe('You have more than 30 sections. Join some under one heading.')
    expect(ownProblem(`# ${'x'.repeat(61)}`)).toBe('That heading is too long. Keep it to 60 characters.')
    expect(ownProblem('#Sizes is fine as a paragraph')).toBeNull()
    expect(ownProblem('  \n ')).toBe('Write your words, or use your settings again.')
    expect(ownProblem('<script>alert(1)</script>')).toBeNull()
  })
})
