'use client'

import Link from 'next/link'
import { cartLink } from '@/lib/cart-link'
import { useBag, type Caps } from '@/lib/bag'
import { remove, setQty } from '@/lib/bag-ops'
import { rupees } from '@/lib/money'
import { Icon } from './icons'

export type BagWords = { checkoutOrigin: string; caps: Caps; delivery: string; cod: string | null }

/** The bag: lines (photo, size and colour, price as the page gave it, − and +, Remove), the delivery and pay-on-delivery
 *  words, "Total at checkout", and one button to the store's own checkout, which prices everything again. No sums here.
 *  The drawer and /bag share it; `onContinue` closes the drawer (on /bag "Continue shopping" is a link). */
export function BagView({ words, onContinue }: { words: BagWords; onContinue?: () => void }) {
  const lines = useBag()
  const { caps } = words
  // A link in both places (mockup): on /bag it goes to the shop's products; in the drawer it closes the drawer.
  const keep = (cls: string) => <Link className={cls} href="/products" prefetch={false} onClick={onContinue ? (e) => { e.preventDefault(); onContinue() } : undefined}>Continue shopping</Link>
  if (!lines.length) return <div className="mid"><p className="mt">Your bag is empty</p>{keep('btn')}</div>
  // The shopper's own utm_ tags from their first page, read at the tap (never during render).
  const checkout = () => {
    let utm: Record<string, string> = {}
    try { utm = Object.fromEntries([...new URLSearchParams(sessionStorage.getItem('landing') ?? '')].filter(([k]) => k.startsWith('utm_'))) } catch { /* private window */ }
    location.assign(cartLink(words.checkoutOrigin, lines, utm))
  }
  return (
    <div className="bagv">
      <ul className="bl">
        {lines.map((l) => (
          <li key={l.variantId}>
            <div className="bi im">{l.image ? <img src={l.image.url} width={l.image.width} height={l.image.height} alt="" loading="lazy" /> : <div className="ph" aria-hidden="true" />}</div>
            <div className="bt">
              {l.handle ? <Link href={`/products/${l.handle}`} prefetch={false} className="t">{l.title}</Link> : <span className="t">{l.title}</span>}
              {l.size ? <span className="mut">{l.size}</span> : null}
              <span className="p">{rupees(l.price)}{l.priorPrice ? <s>{rupees(l.priorPrice)}</s> : null}</span>
              <div className="qr">
                <div className="qty" role="group" aria-label={`Quantity of ${l.title}`}>
                  <button type="button" aria-label={`One less ${l.title}`} disabled={l.qty <= 1} onClick={() => setQty(l.variantId, l.qty - 1, caps)}><Icon name="minus" size={16} /></button>
                  <span aria-live="polite">{l.qty}</span>
                  <button type="button" aria-label={`One more ${l.title}`} disabled={l.qty >= caps.maxQty} onClick={() => setQty(l.variantId, l.qty + 1, caps)}><Icon name="plus" size={16} /></button>
                </div>
                <button type="button" className="rm" onClick={() => remove(l.variantId)} aria-label={`Remove ${l.title}`}><Icon name="trash" size={16} />Remove</button>
              </div>
            </div>
          </li>
        ))}
      </ul>
      <dl className="bw">
        <div><dt>Delivery</dt><dd>{words.delivery}</dd></div>
        {words.cod ? <div><dt>Pay on delivery</dt><dd>{words.cod}</dd></div> : null}
        <div className="tot"><dt>Total</dt><dd>at checkout</dd></div>
      </dl>
      <button type="button" className="btn block" onClick={checkout}>Checkout</button>
      <p className="sec-l mut"><Icon name="shield" size={16} />Secure checkout</p>
      <p className="keep">{keep('lnk')}</p>
    </div>
  )
}

export default BagView
