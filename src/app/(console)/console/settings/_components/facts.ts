import { isCountingVisits } from '@/lib/env'
import type { ShopFacts } from '@/components/shop-preview/previews'
import type { shopWithSettings } from '@/lib/queries/settings'

type Row = NonNullable<Awaited<ReturnType<typeof shopWithSettings>>>

/** A shop's row as the previews read it: one mapping, used by every Settings page. `offersEkcode`: from `ekcodeOffered` (src/lib/ekcode/offered.ts), so the privacy preview matches the shop's page. */
export function shopFacts(shop: Row, shopDomain: string, offersEkcode: boolean): ShopFacts {
  const s = shop.settings
  return {
    countsVisits: isCountingVisits(), offersEkcode,
    shopName: shop.name, slug: shop.slug, shopDomain,
    legalName: s.legalName, address: s.address, originCountry: s.originCountry, orderPrefix: s.orderPrefix,
    supportEmail: s.supportEmail, supportPhone: s.supportPhone, whatsapp: s.whatsapp, instagram: s.instagram,
    grievanceName: s.grievanceName, grievanceRole: s.grievanceRole, grievanceEmail: s.grievanceEmail, grievancePhone: s.grievancePhone,
    accent: s.accent, displayFont: s.displayFont, tagline: s.tagline, shopLanguage: s.shopLanguage,
    returnKind: s.returnKind as ShopFacts['returnKind'], returnDays: s.returnDays, sells: s.sells, refundDays: { min: s.refundDaysMin, max: s.refundDaysMax },
    codOn: s.codOn, codMin: s.codMin, codMax: s.codMax, codCharge: s.codCharge, codBlockedPincodes: s.codBlockedPincodes,
    shippingFlat: s.shippingFlat, freeShippingAbove: s.freeShippingAbove, dispatchDays: s.dispatchDays, metroDays: s.metroDays, restDays: s.restDays,
    pricesIncludeGst: s.pricesIncludeGst, gstin: s.gstin, gstScheme: s.gstScheme, turnoverBand: s.turnoverBand, gstFiling: s.gstFiling, homeState: s.homeState, b2bInvoices: s.b2bInvoices, defaultHsn: s.defaultHsn, invoiceSeries: s.invoiceSeries,
    logoUrl: s.logoUrl, docLogo: s.docLogo, docSignatory: s.docSignatory, docNote: s.docNote, slipSize: s.slipSize,
  }
}

/** The stored values a section's form starts from, keyed as the section's fields are. */
export function storedValues(f: ShopFacts): Record<string, unknown> {
  return { ...f, name: f.shopName }
}
