import Link from 'next/link'
import { rupees, type Card, type Swatch } from '@/lib/frrata'
import { Photo } from './photo'

const HEX = /^#[0-9A-Fa-f]{6}$/

/** The colours a product comes in, as small dots (the API's own hex; a colour with none is left out). */
export function Dots({ colours }: { colours: Swatch[] }) {
  const shown = colours.filter((c) => c.hex && HEX.test(c.hex))
  if (!shown.length) return null
  const more = shown.length - 4
  return (
    <span className="dots" role="img" aria-label={`Colours: ${colours.map((c) => c.value).join(', ')}`}>
      {shown.slice(0, 4).map((c) => <i key={c.value} style={{ background: c.hex! }} />)}{more > 0 ? `+${more}` : null}
    </span>
  )
}

/** A product in a list: photo, its one offer tag, the colours, title, price (a struck prior price after a recent cut). */
export function ProductCard({ p, priority = false, sizes = '(max-width: 899px) 50vw, 25vw' }: { p: Card; priority?: boolean; sizes?: string }) {
  const sold = p.availability?.kind === 'sold_out'
  return (
    <Link href={`/products/${p.handle}`} className={sold ? 'cd so' : 'cd'} prefetch={false}>
      <div className="im">
        <Photo image={p.image} sizes={sizes} priority={priority} />
        {p.badge ? <span className="tag">{p.badge}</span> : null}
        {sold ? <span className="soldl">Sold out</span> : null}
      </div>
      <Dots colours={p.colours} />
      <span className="t">{p.title}</span>
      {p.price ? <span className="p">{p.price.min !== p.price.max ? 'From ' : ''}{rupees(p.price.min)}{p.price.priorPrice ? <s>{rupees(p.price.priorPrice)}</s> : null}</span> : null}
    </Link>
  )
}
