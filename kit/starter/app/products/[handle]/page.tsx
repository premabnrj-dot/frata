import Link from 'next/link'
import { notFound, permanentRedirect } from 'next/navigation'
import { chrome, product, rupees, type MenuLink, type Product } from '@/lib/frrata'
import { shortDate } from '@/lib/format'
import { storeHref } from '@/lib/links'
import { bagWords, codDetail, deliveryLine, freeAbove, metroLine, returnsLine } from '@/lib/words'
import { AddToBag } from '@/components/add-to-bag'
import { ProductCard } from '@/components/card'
import { Gallery } from '@/components/gallery'
import { Icon } from '@/components/icons'
import { Photo } from '@/components/photo'
import { SizeGuide, SizeGuideButton } from '@/components/size-guide'
import { canOrder } from '@/components/status-band'

type Props = { params: Promise<{ handle: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }

export async function generateMetadata({ params }: Props) {
  const p = await product((await params).handle)
  if (!p) return {}
  return { title: p.seo.title || p.title, description: p.seo.description || undefined, alternates: { canonical: `/products/${p.handle}` } }
}

/** The menu entries down to the product's collection (its parents, then itself), from the main menu; else the collection alone. */
function trail(menu: MenuLink[], handle: string): MenuLink[] | null {
  for (const m of menu) {
    if (m.link === `/collections/${handle}`) return [m]
    const below = trail(m.children ?? [], handle)
    if (below) return [m, ...below]
  }
  return null
}

const sizeAt = (p: Product) => Math.max(0, p.options.findIndex((o) => o.toLowerCase() === 'size'))
const colourAt = (p: Product) => p.options.findIndex((o) => /^colou?r$/i.test(o))

/** One product. An old address answers with the current handle. A ?colour= the product doesn't have is a 404. Only what the
 *  API gives: no invented fabric, care or delivery words. Prices as given, never worked out here. */
export default async function ProductPage({ params, searchParams }: Props) {
  const { handle } = await params
  const sp = await searchParams
  const [p, c] = await Promise.all([product(handle), chrome()])
  if (!p) notFound()
  if (p.handle !== handle) permanentRedirect(`/products/${p.handle}`)
  const s = c.shop
  if (!s) throw new Error('Frrata: the shop did not load')
  const values = p.colours.map((x) => x.value)
  const asked = typeof sp.colour === 'string' ? sp.colour : null
  if (sp.colour !== undefined && (asked === null || !values.includes(asked))) notFound()
  const colour = asked ?? values[0] ?? null
  const cAt = colourAt(p)
  const mine = p.images.filter((im) => !colour || !im.colour || im.colour === colour)
  const images = mine.length ? mine : p.images
  const pool = p.variants.filter((v) => cAt < 0 || !colour || v.values[cAt] === colour)
  const sizes = (pool.length ? pool : p.variants).map((v) => {
    const label = v.values[sizeAt(p)] ?? v.values.join(' / ')
    const a = v.availability
    const note = a.kind === 'low_stock' && a.left ? `Only ${a.left} left in ${label}`
      : a.kind === 'preorder' && a.shipsBy ? `Ships by ${shortDate(a.shipsBy)}`
      : a.kind === 'made_to_order' && a.leadDays ? `Ships in ${a.leadDays[0]}–${a.leadDays[1]} days` : null
    return { id: v.id, label, price: v.price, priorPrice: v.priorPrice, canBuy: a.kind !== 'sold_out', note, low: a.kind === 'low_stock' && !!a.left }
  })
  const small = images[0]?.sizes[0]
  const thumb = images[0] && small ? { url: small.url, width: small.width, height: Math.round(small.width * images[0].height / images[0].width) } : null
  const first = p.variants.find((v) => v.mrp)
  const mrp = first?.mrp && p.price && first.mrp !== p.price.min ? first.mrp : null
  const path = trail(c.menu, p.collection?.handle ?? '') ?? (p.collection ? [{ label: p.collection.title, link: `/collections/${p.collection.handle}`, icon: null }] : [])
  const rows: [Parameters<typeof Icon>[0]['name'], string, string | null][] = []
  const d = deliveryLine(s)
  if (d) rows.push(['truck', d, [metroLine(s), freeAbove(s)].filter(Boolean).join(' · ') || null])
  if (s.payOnDelivery.on) rows.push(['cash', 'Pay on delivery', codDetail(s)])
  const r = returnsLine(s)
  if (r) rows.push(['return', r, null])
  // "Care" is the product's own detail row of that name, drawn as its own closed accordion (mockup); the rest stay under Details.
  const care = p.details.filter((x) => /^care\b/i.test(x.name))
  const specs = p.details.filter((x) => !/^care\b/i.test(x.name))
  const model = p.model ? `The model is ${p.model.height} and wears ${p.model.size}.` : null
  return (
    <div className="pdp wrap">
      <nav aria-label="Breadcrumb" className="crumbs">
        <ol>
          <li><Link href="/" prefetch={false}>Home</Link></li>
          {path.map((m) => { const h = storeHref(m.link, s); return <li key={m.link}>{h ? <Link href={h} prefetch={false}>{m.label}</Link> : m.label}</li> })}
          <li aria-current="page">{p.title}</li>
        </ol>
      </nav>
      <div className="cols">
        <Gallery images={images} />
        <div className="info">
          {p.badge ? <span className="tag in">{p.badge}</span> : null}
          <h1>{p.title}</h1>
          {p.price ? (
            <p className="price">
              <span>{p.price.min !== p.price.max ? 'From ' : ''}{rupees(p.price.min)}</span>
              {p.price.priorPrice ? <s>{rupees(p.price.priorPrice)}</s> : null}
            </p>
          ) : null}
          {mrp || s.pricesIncludeGst ? <p className="mut small">{mrp ? `MRP ${rupees(mrp)}` : ''}{mrp && s.pricesIncludeGst ? ' · ' : ''}{s.pricesIncludeGst ? 'Inclusive of all taxes' : ''}</p> : null}
          {p.offers.length ? (
            <ul className="offers">{p.offers.map((o) => <li key={o.label}><Icon name="tag" size={16} />{o.label}{o.endsAt ? ` · Ends ${shortDate(o.endsAt)}` : ''}</li>)}</ul>
          ) : null}
          {p.colours.length > 1 ? (
            <div className="cl">
              <p className="lh"><span className="lbl">Colour</span><span>{colour}</span></p>
              <ul className="sw">
                {p.colours.map((x) => (
                  <li key={x.value}>
                    <Link href={`/products/${p.handle}?colour=${encodeURIComponent(x.value)}`} prefetch={false} replace scroll={false} aria-label={x.value} aria-current={x.value === colour ? 'true' : undefined}>
                      <i style={x.hex ? { background: x.hex } : undefined} />
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {canOrder(s) ? <AddToBag key={colour ?? ''} title={p.title} handle={p.handle} image={thumb} caps={bagWords(s).caps} colour={p.colours.length > 1 ? colour : null} sizes={sizes} guide={<SizeGuideButton chart={p.sizeChart} />} model={model} price={p.price ? <><b>{rupees(p.price.min)}</b>{p.price.priorPrice ? <s>{rupees(p.price.priorPrice)}</s> : null}</> : null} /> : null}
          {rows.length ? (
            <ul className="rows">{rows.map(([icon, words, sub]) => <li key={icon}><Icon name={icon} size={24} /><p><b>{words}</b>{sub ? <span>{sub}</span> : null}</p></li>)}</ul>
          ) : null}
          {p.description || specs.length || care.length ? (
            <div className="acc">
              {p.description ? <Acc title="Description" open><p>{p.description}</p></Acc> : null}
              {specs.length ? <Acc title="Details" open><dl>{specs.map((x, i) => <div key={i}><dt>{x.name}</dt><dd>{x.value}</dd></div>)}</dl></Acc> : null}
              {care.length ? <Acc title="Care">{care.map((x, i) => <p key={i}>{x.value}</p>)}</Acc> : null}
            </div>
          ) : null}
        </div>
      </div>
      {p.stories.map((st, i) => (
        <section key={i} className="sec str">
          {st.image ? <div className="im w"><Photo image={st.image} sizes="(max-width: 899px) 100vw, 50vw" /></div> : null}
          <div className="story"><h2>{st.title}</h2><p className="mut">{st.text}</p>{st.notes.length ? <ul>{st.notes.map((n) => <li key={n}>{n}</li>)}</ul> : null}</div>
        </section>
      ))}
      {p.pairs.length ? (
        <section className="sec"><div className="sec-h"><h2>Wear it with</h2></div><div className="grid">{p.pairs.slice(0, 4).map((x) => <ProductCard key={x.id} p={x} sizes="(max-width: 899px) 45vw, 22vw" />)}</div></section>
      ) : null}
      <SizeGuide chart={p.sizeChart} model={p.model} />
      {p.jsonLd ? <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: p.jsonLd }} /> : null}
    </div>
  )
}

/** One accordion row of the product page: a <details> (no script), a plus when shut and a minus when open. */
function Acc({ title, open, children }: { title: string; open?: boolean; children: React.ReactNode }) {
  return <details open={open}><summary>{title}<Icon name="plus" size={20} /><Icon name="minus" size={20} /></summary><div className="a">{children}</div></details>
}
