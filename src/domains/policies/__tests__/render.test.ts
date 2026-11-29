import { describe, expect, it } from 'vitest'
import { EKCODE_PRIVACY, FACT_KEYS, FACT_LABEL, ekcodeLineMissing, missingFacts, paragraphsOf, policyState, POLICY_PAGES, renderPolicy, type PolicyFacts, type PolicySection } from '../render'
import { answerText, boundAnswer, type Bound } from '../answers'

const inr = (p: number) => `₹${(p / 100).toLocaleString('en-IN')}`
const full: PolicyFacts = {
  shopName: 'Kesar Studio', legalName: 'Kesar Studio LLP', address: '14 Shanti Nagar, Indore 452009', supportEmail: 'hello@kesar.in', supportPhone: '9827041000',
  grievanceName: 'Riya Mehta', grievanceRole: 'Partner', grievanceEmail: 'care@kesar.in', grievancePhone: '9827041001',
  returnKind: 'exchange_or_refund', returnDays: 7, refundDays: { min: 5, max: 7 }, shippingFlat: 7900, freeShippingAbove: 199900, dispatchDays: 2, metroDays: 4, restDays: 7,
  codOn: true, codMax: 300000, codCharge: 4900, pricesIncludeGst: true, sells: ['women', 'ethnic'],
}
const text = (sections: PolicySection[]) => paragraphsOf(sections).map((para) => para.map((p) => ('text' in p ? p.text : p.value ?? `[${FACT_LABEL[p.fact]}]`)).join('')).join('\n')

describe('renderPolicy', () => {
  it('follows the settings: change the shipping charge and the page changes', () => {
    expect(text(renderPolicy('shipping', full, inr))).toContain('Shipping costs ₹79, and is free on orders above ₹1,999.')
    expect(text(renderPolicy('shipping', { ...full, shippingFlat: 9900 }, inr))).toContain('Shipping costs ₹99')
    expect(text(renderPolicy('shipping', full, inr))).toContain('You can pay on delivery on orders up to ₹3,000. The ₹49 charge shows before you order.')
  })
  it('says exactly what a shopper may ask for', () => {
    expect(text(renderPolicy('returns', { ...full, returnKind: 'exchange_only' }, inr))).not.toContain('We send your refund')
    expect(text(renderPolicy('returns', { ...full, returnKind: 'none' }, inr))).toContain('cannot be returned')
  })
  it('says what a returned item must be, by what the shop sells', () => {
    expect(text(renderPolicy('returns', full, inr))).toContain('unused, unwashed and with their tags')
    const beauty = text(renderPolicy('returns', { ...full, sells: ['beauty'] }, inr))
    expect(beauty).toContain('only unopened, with their seal intact')
    expect(beauty).not.toContain('unwashed')
    const mixed = text(renderPolicy('returns', { ...full, sells: ['women', 'jewellery', 'wellness'] }, inr))
    expect(mixed).toContain('unwashed'); expect(mixed).toContain('original packaging'); expect(mixed).toContain('seal intact')
  })
  it('a complete shop has nothing missing on any page', () => {
    for (const [page] of POLICY_PAGES) expect(missingFacts(renderPolicy(page, full, inr)), page).toEqual([])
  })
  it('names what is missing', () => {
    const m = missingFacts(renderPolicy('contact', { ...full, grievanceName: '', legalName: ' ' }, inr))
    expect(m).toEqual(['legal business name', 'grievance officer'])
  })
})

describe('privacy while visits are counted (A·2)', () => {
  it('never says "nothing else" while visits are counted, and says what is counted', () => {
    const text = (f: PolicyFacts) => paragraphsOf(renderPolicy('privacy', f, (p) => `₹${p}`)).map((para) => para.map((x) => ('text' in x ? x.text : x.value)).join('')).join('\n')
    expect(text(full)).toContain('nothing else without asking you')
    const counting = text({ ...full, countsVisits: true })
    expect(counting).not.toContain('nothing else')
    expect(counting).toContain('We count visits to this store')
    expect(counting).toContain('deleted after 90 days')
  })
})

describe('privacy while the checkout offers EkCode (default-on precondition b)', () => {
  it('says what EkCode does, the browser number and its beacon, and that EkCode gets details only when chosen', () => {
    const on = text(renderPolicy('privacy', { ...full, offersEkcode: true }, inr))
    for (const line of EKCODE_PRIVACY) expect(on).toContain(line)
    expect(on).toContain('If you choose EkCode, we share them with EkCode too.')
    const off = text(renderPolicy('privacy', full, inr))
    expect(off).not.toMatch(/EkCode/)
    expect(off).toContain('shared only with the courier that delivers your order.')
    expect(missingFacts(renderPolicy('privacy', { ...full, offersEkcode: true }, inr))).toEqual([])
  })
  it('a rewritten privacy page that never mentions EkCode is flagged while the checkout offers it', () => {
    expect(ekcodeLineMissing({ offersEkcode: true }, 'We keep your details safe.')).toBe(true)
    expect(ekcodeLineMissing({ offersEkcode: true }, 'We use ekcode at checkout.')).toBe(false)
    expect(ekcodeLineMissing({ offersEkcode: false }, 'We keep your details safe.')).toBe(false)
    expect(ekcodeLineMissing({ offersEkcode: true }, null)).toBe(false)
    expect(ekcodeLineMissing({ offersEkcode: true }, '   ')).toBe(false)
  })
})

describe('policyState: one rule for Settings home and Policies', () => {
  it('own words have no gaps; a privacy page of own words must name EkCode while the checkout offers it; blank is not own', () => {
    expect(policyState('contact', { ...full, legalName: '' }, null, inr)).toMatchObject({ own: false, gaps: ['legal business name'], needs: true })
    expect(policyState('contact', { ...full, legalName: '' }, 'Our own words.', inr)).toMatchObject({ own: true, gaps: [], needs: false })
    expect(policyState('contact', { ...full, legalName: '' }, '   ', inr)).toMatchObject({ own: false, needs: true })
    expect(policyState('privacy', { ...full, offersEkcode: true }, 'We keep details safe.', inr)).toMatchObject({ ekcodeMissing: true, needs: true })
    expect(policyState('privacy', { ...full, offersEkcode: true }, null, inr)).toMatchObject({ ekcodeMissing: false, needs: false })
    expect(policyState('terms', { ...full, offersEkcode: true }, 'No mention.', inr).ekcodeMissing).toBe(false)
  })
})

// S5a·0 regression net (plan docs/plans/2026-11-29-s5a-policies-and-checkout.md): the words every page says today, per
// returns kind, with zones on and off and EkCode on and off, for a complete store and a sparse one. S5a·2 and S5a·3
// change some of these words on purpose; the snapshot diff shows each one.
describe('policy words today (S5a·0)', () => {
  const zones = [
    { name: 'Metro', charge: 5000, freeAbove: 199900, daysMin: 2, daysMax: 3, codOn: true, codCharge: 4900, codMax: 300000 },
    { name: 'Rest of India', charge: 0, freeAbove: null, daysMin: 4, daysMax: 7, codOn: false, codCharge: 0, codMax: null },
  ]
  const sparse: Partial<PolicyFacts> = { legalName: '', address: ' ', supportPhone: '', grievanceName: '', grievanceEmail: '', grievancePhone: '' }
  // Facts in braces, so a run moving between text and fact shows; a missing fact as [its label].
  // A heading as "## Heading" (S5a·3: Returns gains "Questions"; the other four pages are one section with none).
  const words = (sections: PolicySection[]) => sections.flatMap((s) => [...(s.heading ? [`## ${s.heading}`] : []),
    ...s.paragraphs.map((para) => para.map((p) => ('text' in p ? p.text : p.value === null ? `[${FACT_LABEL[p.fact]}]` : `{${p.value}}`)).join(''))])
  const KINDS = ['exchange_or_refund', 'exchange_only', 'refund_only', 'none'] as const
  for (const [page] of POLICY_PAGES) for (const returnKind of KINDS) for (const withZones of [false, true]) for (const offersEkcode of [false, true]) {
    it(`${page} · ${returnKind} · zones ${withZones ? 'on' : 'off'} · EkCode ${offersEkcode ? 'on' : 'off'}`, () => {
      const f: PolicyFacts = { ...full, returnKind, offersEkcode, zones: withZones ? zones : null }
      const complete = renderPolicy(page, f, inr), thin = renderPolicy(page, { ...f, ...sparse }, inr)
      expect({ complete: words(complete), missing: missingFacts(complete), sparse: words(thin), sparseMissing: missingFacts(thin) }).toMatchSnapshot()
    })
  }
})

describe('FAQ answers follow the policy (S5a·0)', () => {
  const none = {}
  const said = (k: Bound) => { const r = boundAnswer(k, full, none, inr); return r && 'pieces' in r ? answerText(r.pieces) : r }
  it('returns, delivery and Pay on delivery answer with the policy’s own paragraph', () => {
    expect(said('returns')).toBe('You can return or exchange an item within 7 days of delivery. Clothes, footwear and accessories must be unused, unwashed and with their tags.')
    expect(said('returns')).toBe(text(renderPolicy('returns', full, inr)).split('\n')[0])
    expect(said('delivery')).toBe(text(renderPolicy('shipping', full, inr)).split('\n')[0])
    expect(said('cod')).toBe('You can pay on delivery on orders up to ₹3,000. The ₹49 charge shows before you order.')
    expect(boundAnswer('cod', { ...full, codOn: false }, none, inr)).toEqual({ pieces: [{ text: 'No. Every order is paid online when you place it.' }] })
    // With Delivery Zones, the first zone that takes Pay on delivery answers (S5a·2b's zone sentences).
    const zoned = { ...full, zones: [{ name: 'Rest of India', charge: 0, freeAbove: null, daysMin: 4, daysMax: 7, codOn: false, codCharge: 0, codMax: null },
      { name: 'Metro', charge: 5000, freeAbove: 199900, daysMin: 2, daysMax: 3, codOn: true, codCharge: 4900, codMax: 300000 }] }
    const r = boundAnswer('cod', zoned, none, inr)
    expect(r && 'pieces' in r ? answerText(r.pieces) : r).toBe('Delivery to Metro costs ₹50, free above ₹1,999. It takes 2–3 days. You can pay on delivery on orders up to ₹3,000, with a ₹49 charge.')
  })
  it('a rewritten page answers { policy }; a blank one does not; a missing fact leaves the question out', () => {
    expect(boundAnswer('returns', full, { returns: 'Our own words.' }, inr)).toEqual({ policy: 'returns' })
    expect(boundAnswer('delivery', full, { shipping: 'Ours.' }, inr)).toEqual({ policy: 'shipping' })
    expect(boundAnswer('cod', full, { shipping: 'Ours.' }, inr)).toEqual({ policy: 'shipping' })
    expect(boundAnswer('returns', full, { returns: '   ' }, inr)).not.toEqual({ policy: 'returns' })
    expect(boundAnswer('returns', { ...full, returnKind: 'none', supportEmail: '' }, none, inr)).toBeNull()
  })
})

describe('facts are keyed (S5a·2)', () => {
  const zones = [{ name: 'Metro', charge: 5000, freeAbove: 199900, daysMin: 2, daysMax: 3, codOn: true, codCharge: 4900, codMax: 300000 }]
  const all = POLICY_PAGES.flatMap(([page]) => (['exchange_or_refund', 'exchange_only', 'refund_only', 'none'] as const).flatMap((returnKind) =>
    [null, zones].flatMap((z) => [false, true].flatMap((offersEkcode) => paragraphsOf(renderPolicy(page, { ...full, returnKind, offersEkcode, zones: z }, inr)).flat()))))
  it('every fact renderPolicy emits is one of FACT_KEYS, and every key is emitted somewhere', () => {
    const seen = new Set(all.flatMap((p) => ('fact' in p ? [p.fact] : [])))
    for (const k of seen) expect(FACT_KEYS).toContain(k)
    expect([...seen].sort()).toEqual([...FACT_KEYS].sort())
    for (const k of FACT_KEYS) expect(FACT_LABEL[k].length, k).toBeGreaterThan(0)
  })
  it('the returns page states the store’s own refund time, as the store sending it', () => {
    const said = (refundDays: { min: number; max: number }) => text(renderPolicy('returns', { ...full, refundDays }, inr))
    expect(said({ min: 3, max: 4 })).toContain('We send your refund within 3–4 working days of getting the item back')
    expect(said({ min: 10, max: 10 })).toContain('We send your refund within 10 working days of getting the item back')
    expect(paragraphsOf(renderPolicy('returns', full, inr)).flat()).toContainEqual({ fact: 'refund_time', value: '5–7 working days' })
    expect(said({ min: 3, max: 4 })).not.toMatch(/7 working days/)
  })
})

// S5a·3: the returns page as drawn (plan § Words, mockup PO.ours), per kind: section 1 with no heading (the page's title
// is the h1), then "Questions" with the grievance officer.
describe('the returns page as drawn (S5a·3)', () => {
  const page = (returnKind: PolicyFacts['returnKind']) => renderPolicy('returns', { ...full, returnKind, sells: ['women'] }, inr)
    .map((s) => ({ heading: s.heading, paragraphs: s.paragraphs.map((para) => para.map((p) => ('text' in p ? p.text : `{${p.value}}`)).join('')) }))
  const cond = 'Clothes, footwear and accessories must be unused, unwashed and with their tags.'
  const start = 'Write to {hello@kesar.in} with your order number. We collect the item from your address where the courier serves your PIN code.'
  const refund = 'We send your refund within {5–7 working days} of getting the item back. It goes the way you paid. Pay on delivery orders are refunded by UPI or bank transfer.'
  const damaged = 'Damaged, faulty or wrong items are always taken back, whatever the window.'
  const questions = { heading: 'Questions', paragraphs: ['Write to our grievance officer, {Riya Mehta}, at {care@kesar.in}.'] }
  it('refunds only, exchanges or refunds, exchanges only, none', () => {
    expect(page('refund_only')).toEqual([{ heading: null, paragraphs: [`You can return an item within {7 days} of delivery. ${cond}`, start, refund, damaged] }, questions])
    expect(page('exchange_or_refund')).toEqual([{ heading: null, paragraphs: [`You can return or exchange an item within {7 days} of delivery. ${cond}`, start, refund, damaged] }, questions])
    expect(page('exchange_only')).toEqual([{ heading: null, paragraphs: [`You can exchange an item within {7 days} of delivery. ${cond}`, start, damaged] }, questions])
    expect(page('none')).toEqual([{ heading: null, paragraphs: ['Items cannot be returned or exchanged unless they arrive damaged, faulty or not what you ordered. Write to {hello@kesar.in} within 48 hours of delivery with a photo. We will replace the item or refund you in full.'] }, questions])
  })
  it('the four other pages are one section with no heading', () => {
    for (const [p] of POLICY_PAGES) if (p !== 'returns') {
      const s = renderPolicy(p, full, inr)
      expect(s, p).toHaveLength(1)
      expect(s[0]!.heading, p).toBeNull()
    }
  })
  it('a missing grievance officer is a gap on Returns too', () => {
    expect(missingFacts(renderPolicy('returns', { ...full, grievanceName: '' }, inr))).toEqual(['grievance officer'])
  })
})
