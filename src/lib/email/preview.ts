import 'server-only'
import { shopSettingsFor } from '@/lib/queries/storefront'
import { emailLookAccent } from '@/lib/theme-seam/colours'
import { paperAccent } from '@/domains/documents/paper'
import type { OrderMessage } from '@/domains/messaging/events'
import type { EmailWords } from '@/domains/email/words'
import { composeOrderEmail } from './compose'
import { emailBrand } from './brand'

// =============================================================================
// FILE: src/lib/email/preview.ts — WHAT AN ORDER EMAIL LOOKS LIKE FOR THIS SHOP, on a sample order (Settings › Emails
// to shoppers). Built by the same composeOrderEmail the sender uses. Shown in <iframe sandbox="" srcdoc>: no scripts,
// no same origin (security review M1).
// =============================================================================

export async function previewOrderEmail(tenantId: string, kind: OrderMessage, words: Partial<EmailWords> | null) {
  const shop = await shopSettingsFor(tenantId)
  if (!shop) return null
  const now = new Date()
  const cod = kind !== 'finish_paying'
  const brand = await emailBrand(tenantId, paperAccent(await emailLookAccent(tenantId, shop)), shop.logoUrl, now, false)
  return composeOrderEmail({
    kind, shop: { ...shop, logoUrl: brand.logoUrl }, accent: brand.accent, onAccent: brand.on,
    order: { id: '00000000-0000-0000-0000-000000000000', number: 1043, total: 249000, customerName: 'Asha Rao', placedAt: now, paymentMethod: cod ? 'cod' : 'prepaid',
      payBy: null, paidAt: null, switchedToCodAt: null, confirmedAt: null, heldAt: null, packedAt: null, cancelledAt: kind === 'cancelled' ? now : null,
      shippedAt: kind === 'shipped' || kind === 'delivered' ? now : null, ndrAt: null, deliveredAt: kind === 'delivered' ? now : null, lostAt: null,
      rtoInitiatedAt: null, rtoDeliveredAt: null, stockShort: false },
    lines: [{ title: 'Chanderi kurta set', values: ['Rust', 'M'], qty: 1 }],
    ship: { courier: 'Delhivery', tracking: '1490 2231 0094' }, own: words, to: 'asha@example.com', replyTo: shop.supportEmail || 'support@example.com',
  })
}
