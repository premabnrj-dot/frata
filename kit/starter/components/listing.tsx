import Link from 'next/link'
import { rupees, type Facets, type Listing } from '@/lib/frrata'
import { applied, hrefFor, SORTS, type Query } from '@/lib/query'
import { ProductCard } from './card'
import { Icon } from './icons'

// A list of products with its filters (a collection, or every product). All of it is server HTML: the filter sheet and the
// sort sheet are popovers (a dropdown under the button on a desktop), the filters are a GET form, the chips and the page
// numbers are links. The one form is the phone's sheet and the desktop's side column. No script runs for any of it.
// The API takes one value of each filter, so each group is a set of radio buttons.

const priceLabel = (b: Facets['prices'][number]) => (b.max === null ? `Above ${rupees(b.min)}` : b.min === 0 ? `Under ${rupees(b.max)}` : `${rupees(b.min)} – ${rupees(b.max)}`)
const word = (n: number) => `${n} ${n === 1 ? 'product' : 'products'}`

export function ListingView({ title, description, base, q, f, list }: { title: string; description?: string; base: string; q: Query; f: Facets | null; list: Listing }) {
  const hasMenu = !!f && (f.sizes.length > 0 || f.colours.length > 0 || f.prices.length > 0 || f.inStock > 0)
  const n = applied(q)
  const without = (k: 'size' | 'colour' | 'price' | 'stock'): Query => ({ ...q, [k]: k === 'stock' ? false : null, page: 1 }) as Query
  const chips: { label: string; href: string }[] = []
  if (f) {
    if (q.size) chips.push({ label: `Size ${f.sizes.find((x) => x.value === q.size)?.label ?? q.size}`, href: hrefFor(base, without('size')) })
    if (q.colour) chips.push({ label: `Colour ${f.colours.find((x) => x.value === q.colour)?.label ?? q.colour}`, href: hrefFor(base, without('colour')) })
    const band = f.prices.find((x) => x.id === q.price)
    if (q.price && band) chips.push({ label: `Price ${priceLabel(band)}`, href: hrefFor(base, without('price')) })
    if (q.stock) chips.push({ label: 'In stock', href: hrefFor(base, without('stock')) })
  }
  const sortLabel = SORTS.find(([v]) => v === q.sort)?.[1] ?? 'Featured'
  const clear = hrefFor(base, { ...q, size: null, colour: null, price: null, stock: false, page: 1 })
  return (
    <div className="wrap">
      <div className="h1b"><h1>{title}</h1><span className="mut">{word(list.total)}</span></div>
      {description ? <p className="mut desc">{description}</p> : null}
      {hasMenu ? (
        <div className="tools">
          <button type="button" className="tool" popoverTarget="filters"><Icon name="sliders" />Filter{n ? <b>{n}</b> : null}</button>
          <button type="button" className="tool" popoverTarget="sort"><Icon name="sort" />Sort</button>
        </div>
      ) : null}
      <div className={hasMenu ? 'coll' : 'coll solo'}>
        {hasMenu && f ? (
          <aside>
            <form id="filters" method="get" action={base} popover="auto" className="fsheet" aria-label="Filter">
              <div className="dr-h">
                <span className="ti">Filter</span>
                <button type="button" className="ib" popoverTarget="filters" popoverTargetAction="hide" aria-label="Close"><Icon name="close" /></button>
              </div>
              {f.sizes.length ? (
                <fieldset className="fg"><legend>Size</legend>
                  <div className="pill">{f.sizes.map((x) => (
                    <label key={x.value}><input type="radio" name="size" value={x.value} defaultChecked={q.size === x.value} /><span>{x.label}</span></label>
                  ))}</div>
                </fieldset>
              ) : null}
              {f.colours.length ? (
                <fieldset className="fg"><legend>Colour</legend>
                  {f.colours.map((x) => (
                    <label className="frow" key={x.value}><input type="radio" name="colour" value={x.value} defaultChecked={q.colour === x.value} /><span>{x.label}</span><span className="n">{x.count}</span><span className="cb"><Icon name="check" size={16} /></span></label>
                  ))}
                </fieldset>
              ) : null}
              {f.prices.length ? (
                <fieldset className="fg"><legend>Price</legend>
                  {f.prices.map((x) => (
                    <label className="frow" key={x.id}><input type="radio" name="price" value={x.id} defaultChecked={q.price === x.id} /><span>{priceLabel(x)}</span><span className="n">{x.count}</span><span className="cb"><Icon name="check" size={16} /></span></label>
                  ))}
                </fieldset>
              ) : null}
              {f.inStock > 0 ? (
                <fieldset className="fg last"><label className="frow"><span className="fh">In stock</span><span className="n">{f.inStock}</span><input type="checkbox" name="stock" value="in" defaultChecked={q.stock} /><span className="tg" /></label></fieldset>
              ) : null}
              {q.sort !== 'featured' ? <input type="hidden" name="sort" value={q.sort} /> : null}
              <div className="foot">
                <Link className="btn ghost" href={clear} prefetch={false}>Clear all</Link>
                <button type="submit" className="btn">Show {word(list.total)}</button>
              </div>
            </form>
          </aside>
        ) : null}
        <div>
          {hasMenu || chips.length ? (
            <div className="tools2">
              <div className="ch">
                {chips.map((c) => <span key={c.label}>{c.label}<Link href={c.href} prefetch={false} className="ib" aria-label={`Remove ${c.label}`}><Icon name="close" size={16} /></Link></span>)}
                {chips.length ? <Link href={clear} prefetch={false}>Clear all</Link> : null}
              </div>
              {hasMenu ? <button type="button" className="sortb" popoverTarget="sort">Sort: {sortLabel}<Icon name="chev-d" size={16} /></button> : null}
            </div>
          ) : null}
          {list.products.length ? (
            <div className="grid g3">{list.products.map((p, i) => <ProductCard key={p.id} p={p} priority={i === 0 && q.page === 1} />)}</div>
          ) : (
            <div className="mid">
              <h2>{n ? 'No products match these filters.' : 'No products here yet.'}</h2>
              {n ? <Link className="btn ghost" href={clear} prefetch={false}>Clear all filters</Link> : <Link className="btn" href="/" prefetch={false}>Continue shopping</Link>}
            </div>
          )}
          <Pages base={base} q={q} pages={list.pages} />
        </div>
      </div>
      {hasMenu ? (
        <div id="sort" popover="auto" className="sortpop" aria-label="Sort">
          <div className="dr-h">
            <span className="ti">Sort</span>
            <button type="button" className="ib" popoverTarget="sort" popoverTargetAction="hide" aria-label="Close"><Icon name="close" /></button>
          </div>
          <ul>{SORTS.map(([v, label]) => (
            <li key={v}><Link className="mrow l" href={hrefFor(base, { ...q, sort: v, page: 1 })} prefetch={false} aria-current={q.sort === v ? 'true' : undefined}>{label}{q.sort === v ? <Icon name="check" /> : null}</Link></li>
          ))}</ul>
        </div>
      ) : null}
    </div>
  )
}

function Pages({ base, q, pages }: { base: string; q: Query; pages: number }) {
  if (pages < 2) return null
  const at = (page: number) => hrefFor(base, { ...q, page })
  const shown = [...new Set([1, q.page - 1, q.page, q.page + 1, pages].filter((x) => x >= 1 && x <= pages))].sort((a, b) => a - b)
  return (
    <nav className="pg" aria-label="Pages">
      {q.page > 1 ? <Link href={at(q.page - 1)} prefetch={false} aria-label="Previous"><Icon name="chev-l" /></Link> : null}
      {shown.map((x, i) => (
        <span key={x} className="pgi">
          {i > 0 && x - shown[i - 1]! > 1 ? <span>…</span> : null}
          {x === q.page ? <span className="on" aria-current="page">{x}</span> : <Link href={at(x)} prefetch={false}>{x}</Link>}
        </span>
      ))}
      {q.page < pages ? <Link href={at(q.page + 1)} prefetch={false} aria-label="Next"><Icon name="chev-r" /></Link> : null}
    </nav>
  )
}
