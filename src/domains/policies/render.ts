// =============================================================================
// FILE: src/domains/policies/render.ts
//
// A SHOP'S FIVE POLICY PAGES, WRITTEN FROM ITS SETTINGS. Rendered when read,
// never copied: change the shipping charge and the Shipping page follows. A
// merchant may rewrite a page (shop_policies); it then stops following and the
// console says so. Pure. The text is a starting point — the owner has it read
// by a lawyer once (Phase 1 owner call 13).
// =============================================================================

import { POLICY_PAGES, type PolicyPage } from './pages'
export { POLICY_PAGES, type PolicyPage }

import type { PublicZone } from '@/domains/delivery/public'
import { returnLines } from '@/domains/catalogue/packs'
import { refundTimeWords, type DayRange } from '@/domains/orders/refund-time'

export type PolicyFacts = {
  shopName: string
  legalName: string
  address: string
  supportEmail: string
  supportPhone: string
  grievanceName: string
  grievanceRole: string
  grievanceEmail: string
  grievancePhone: string
  returnKind: 'exchange_or_refund' | 'exchange_only' | 'refund_only' | 'none'
  returnDays: number
  /** The store's promise: working days from getting a returned item back to sending its refund (S5a·2, its setting). */
  refundDays: DayRange
  shippingFlat: number
  freeShippingAbove: number
  dispatchDays: number
  metroDays: number
  restDays: number
  codOn: boolean
  codMax: number
  codCharge: number
  pricesIncludeGst: boolean
  /** What the shop sells (shop_settings.sells): beauty and wellness return only sealed (hygiene), jewellery with its packaging. */
  sells: readonly string[]
  /** Frrata counts this shop's visits (A·2, while ANALYTICS_INGEST_ON): the privacy policy then says so, never "nothing
   *  else" (security review 2026-11-11 MED-A). The wording awaits the owner and the lawyer before counting goes live. */
  countsVisits?: boolean
  /** Delivery Zones, while the app is usable: the zones in order; the shipping policy states them (architecture M2). */
  zones?: readonly PublicZone[] | null
  /** EkCode is usable and configured at this shop (on by default, docs/specs/2026-11-16-ekcode-default-on.md
   *  precondition b): the privacy policy then says what EkCode does at checkout. */
  offersEkcode?: boolean
}

/**
 * What the privacy page says when the checkout offers EkCode. DRAFT FOR COUNSEL (docs/setup.md § EkCode A4(e)): the
 * wording is to be settled with counsel before a store with real shoppers offers EkCode. It names EkCode, what it fills
 * in and when a shop gets it, the address saved unless unticked, and the `ek_v` browser id and its daily beacon (the
 * holdout, src/components/modules/ekcode/island.tsx). A rewritten page counts as saying it when it names EkCode.
 */
export const EKCODE_PRIVACY = [
  'This checkout offers EkCode, Frrata’s sign-in for shoppers. If you continue with EkCode, it fills in your name, phone number and address. This store gets them only when you do. EkCode saves your delivery address; to stop this, untick “Save this address to EkCode”. EkCode’s own privacy policy is at ekcode.in/privacy.',
  // Counsel: is a lasting random browser id personal data? "holds no name, phone or address" is the factual claim.
  'Frrata shows EkCode to some shoppers and not others, to see if it helps. For this, your browser keeps a random number and sends it to Frrata once a day. The number holds no name, phone or address.',
] as const
const EKCODE_WORD = /ekcode/i

/** A rewritten privacy page that doesn't mention EkCode while the checkout offers it (precondition c): the console asks
 *  the merchant to add it. */
export const ekcodeLineMissing = (f: Pick<PolicyFacts, 'offersEkcode'>, privacyOverride: string | null | undefined): boolean =>
  !!f.offersEkcode && !!privacyOverride?.trim() && !EKCODE_WORD.test(privacyOverride)

/** One policy page as the console shows it (Settings home and Policies read this, never their own copy): the
 *  merchant's own words or the settings', the facts it is missing, and whether it must say the checkout offers EkCode. */
export function policyState(page: PolicyPage, f: PolicyFacts, override: string | null | undefined, inr: (paise: number) => string): { own: boolean; gaps: string[]; ekcodeMissing: boolean; needs: boolean } {
  const own = !!override?.trim()
  const gaps = own ? [] : missingFacts(renderPolicy(page, f, inr))
  const ekcodeMissing = page === 'privacy' && ekcodeLineMissing(f, override)
  return { own, gaps, ekcodeMissing, needs: gaps.length > 0 || ekcodeMissing }
}

/** Every fact a policy states, by a key that never changes (the API answers it, S5a·6); closed: a new one is added here. */
export const FACT_KEYS = ['return_window', 'refund_time', 'care_email', 'care_phone', 'grievance_officer', 'grievance_email', 'grievance_phone',
  'legal_name', 'registered_address', 'shop_name', 'dispatch_time', 'metro_time', 'rest_time', 'delivery_zone', 'shipping_charge', 'free_above',
  'delivery_time', 'cod_limit', 'cod_charge'] as const
export type FactKey = (typeof FACT_KEYS)[number]
/** The console's words for each fact ("add your grievance email", "Needs: legal business name"). */
export const FACT_LABEL: Record<FactKey, string> = {
  return_window: 'return window', refund_time: 'refund time', care_email: 'customer care email', care_phone: 'customer care phone',
  grievance_officer: 'grievance officer', grievance_email: 'grievance email', grievance_phone: 'grievance phone', legal_name: 'legal business name',
  registered_address: 'registered address', shop_name: 'store name', dispatch_time: 'dispatch time', metro_time: 'metro delivery time',
  rest_time: 'delivery time elsewhere', delivery_zone: 'delivery zone', shipping_charge: 'shipping charge', free_above: 'free shipping above',
  delivery_time: 'delivery time', cod_limit: 'pay on delivery limit', cod_charge: 'pay on delivery charge',
}

/** A run of text, or a fact from settings — `value` null when the merchant has not filled it in. */
export type Piece = { text: string } | { fact: FactKey; value: string | null }
/** A part of a page (S5a·3): its heading (null for the part the page's own title heads) and its paragraphs of pieces. */
export type PolicySection = { heading: string | null; paragraphs: Piece[][] }

/** Every paragraph of a page, in order, for a reader that needs paragraphs only (gaps, the FAQ, plain text). */
export const paragraphsOf = (sections: readonly PolicySection[]): Piece[][] => sections.flatMap((s) => s.paragraphs)
const one = (paragraphs: Piece[][]): PolicySection[] => [{ heading: null, paragraphs }]

const fact = (key: FactKey, value: string | null | undefined): Piece => ({ fact: key, value: value && value.trim() ? value.trim() : null })
const t = (text: string): Piece => ({ text })

/** What a returned item must be, by what the shop sells (a mixed shop gets each line that applies): the category packs'. */
const condition = (sells: readonly string[]): string => returnLines(sells).join(' ')

/** Each page as sections of paragraphs of pieces. `inr` formats paise; injected so this stays pure and shares the
 *  console's formatting. Four pages are one section with no heading; Returns adds "Questions" (S5a·3, plan § Words). */
export function renderPolicy(page: PolicyPage, f: PolicyFacts, inr: (paise: number) => string): PolicySection[] {
  const phone = (p: string) => (p ? `+91 ${p.slice(0, 5)} ${p.slice(5)}` : '')
  switch (page) {
    case 'returns': {
      const questions: PolicySection = { heading: 'Questions', paragraphs: [
        [t('Write to our grievance officer, '), fact('grievance_officer', f.grievanceName), t(', at '), fact('grievance_email', f.grievanceEmail), t('.')],
      ] }
      if (f.returnKind === 'none') return [{ heading: null, paragraphs: [
        [t('Items cannot be returned or exchanged unless they arrive damaged, faulty or not what you ordered. Write to '), fact('care_email', f.supportEmail), t(' within 48 hours of delivery with a photo. We will replace the item or refund you in full.')],
      ] }, questions]
      return [{ heading: null, paragraphs: [
        [t({ exchange_or_refund: 'You can return or exchange an item within ', exchange_only: 'You can exchange an item within ', refund_only: 'You can return an item within ' }[f.returnKind]),
          fact('return_window', `${f.returnDays} days`), t(' of delivery. '), t(condition(f.sells))],
        [t('Write to '), fact('care_email', f.supportEmail), t(' with your order number. We collect the item from your address where the courier serves your PIN code.')],
        ...(f.returnKind !== 'exchange_only' ? [[t('We send your refund within '), fact('refund_time', refundTimeWords(f.refundDays)), t(' of getting the item back. It goes the way you paid. Pay on delivery orders are refunded by UPI or bank transfer.')]] : []),
        [t('Damaged, faulty or wrong items are always taken back, whatever the window.')],
      ] }, questions]
    }
    case 'shipping':
      if (f.zones?.length) return one([
        [t('We dispatch within '), fact('dispatch_time', `${f.dispatchDays} working day${f.dispatchDays === 1 ? '' : 's'}`), t('. Delivery cost and time depend on your PIN code.')],
        // One zone, short sentences (S5a·2b words review): "Delivery to {zone} costs {charge}, free above {amount}. It takes
        // {days}. You can pay on delivery on orders up to {limit}."
        ...f.zones.map((z) => [t('Delivery to '), fact('delivery_zone', z.name),
          ...(z.charge ? [t(' costs '), fact('shipping_charge', inr(z.charge)), ...(z.freeAbove ? [t(', free above '), fact('free_above', inr(z.freeAbove))] : [])] : [t(' is '), fact('shipping_charge', 'free')]),
          t('. It takes '), fact('delivery_time', `${z.daysMin}–${z.daysMax} days`), t('. '),
          ...(f.codOn && z.codOn ? [t('You can pay on delivery'), ...(z.codMax ? [t(' on orders up to '), fact('cod_limit', inr(z.codMax))] : []),
            ...(z.codCharge ? [t(', with a '), fact('cod_charge', inr(z.codCharge)), t(' charge')] : []), t('.')] : [t('Pay online.')])]),
        [t('Checkout shows the cost and the date for your PIN code before you order.')],
      ])
      return one([
        [t('We dispatch within '), fact('dispatch_time', `${f.dispatchDays} working day${f.dispatchDays === 1 ? '' : 's'}`), t('. Delivery takes up to '), fact('metro_time', `${f.metroDays} days`), t(' to metro cities and up to '), fact('rest_time', `${f.restDays} days`), t(' elsewhere.')],
        f.shippingFlat
          ? [t('Shipping costs '), fact('shipping_charge', inr(f.shippingFlat)),
            ...(f.freeShippingAbove ? [t(', and is free on orders above '), fact('free_above', inr(f.freeShippingAbove))] : []), t('.')]
          : [t('Shipping is '), fact('shipping_charge', 'free'), t('.')],
        // Two short sentences, the zone's own words (S5a·4c words review): "You can pay on delivery on orders up to ₹3,000.
        // The ₹49 charge shows before you order."
        ...(f.codOn ? [[t('You can pay on delivery'), ...(f.codMax ? [t(' on orders up to '), fact('cod_limit', inr(f.codMax))] : []), t('.'),
          ...(f.codCharge ? [t(' The '), fact('cod_charge', inr(f.codCharge)), t(' charge shows before you order.')] : [])]] : []),
      ])
    case 'privacy':
      return one([
        [fact('legal_name', f.legalName), t(f.countsVisits
          ? ' collects your name, phone number, email and address to deliver your order and to tell you about it, and asks before using them for anything else.'
          : ' collects your name, phone number, email and address to deliver your order and to tell you about it, and nothing else without asking you.')],
        ...(f.countsVisits ? [[t('We count visits to this store to see which pages and links work: the pages you open, your browser and an approximate city. We don\'t use cookies for this, don\'t store your IP address, and can\'t tell who you are from it. Visit records are deleted after 90 days.')]] : []),
        ...(f.offersEkcode ? EKCODE_PRIVACY.map((line) => [t(line)]) : []),
        [t(f.offersEkcode
          ? 'Online payments are handled by Razorpay; we never see your card or UPI details. We share your details with the courier that delivers your order. If you choose EkCode, we share them with EkCode too.'
          : 'Online payments are handled by Razorpay; we never see your card or UPI details. Your details are shared only with the courier that delivers your order.')],
        [t('To see, correct or delete what we hold about you, write to our grievance officer, '), fact('grievance_officer', f.grievanceName), t(', at '), fact('grievance_email', f.grievanceEmail), t('.')],
      ])
    case 'terms':
      return one([
        [t('This store is run by '), fact('legal_name', f.legalName), t(', '), fact('registered_address', f.address), t('.')],
        [t('Prices are in Indian rupees and '), t(f.pricesIncludeGst ? 'include GST' : 'do not include GST, which is added at checkout'), t('. Every charge is shown before you place your order.')],
        [t('You can cancel an order at no charge until it is dispatched.')],
        [t('A complaint is acknowledged within 48 hours and resolved within a month. Write to '), fact('grievance_officer', f.grievanceName), t(' at '), fact('grievance_email', f.grievanceEmail), t('.')],
      ])
    case 'contact':
      return one([
        [fact('shop_name', f.shopName), t(' is run by '), fact('legal_name', f.legalName), t(', '), fact('registered_address', f.address), t('.')],
        [t('Customer care: '), fact('care_email', f.supportEmail), t(' · '), fact('care_phone', phone(f.supportPhone)), t('.')],
        [t('Grievance officer: '), fact('grievance_officer', f.grievanceName), ...(f.grievanceRole ? [t(`, ${f.grievanceRole}`)] : []), t(' · '), fact('grievance_email', f.grievanceEmail), t(' · '), fact('grievance_phone', phone(f.grievancePhone)), t('. A complaint is acknowledged within 48 hours and resolved within a month.')],
      ])
  }
}

/** The facts a page is missing, in the console's words, for "Missing details". */
export function missingFacts(sections: readonly PolicySection[]): string[] {
  return [...new Set(paragraphsOf(sections).flat().flatMap((p) => ('fact' in p && p.value === null ? [FACT_LABEL[p.fact]] : [])))]
}
