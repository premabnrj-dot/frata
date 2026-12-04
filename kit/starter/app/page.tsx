import Link from 'next/link'
import { api, chrome, collections, previewOr, type Listing, type StorePage } from '@/lib/frrata'
import { instagramHref } from '@/lib/links'
import { ProductCard } from '@/components/card'
import { CollectionTiles } from '@/components/tiles'
import { HomeBlocks } from '@/components/hero'
import { Promises } from '@/components/promises'
import { Icon } from '@/components/icons'

/** Home: the shop's own `home` page leads (when it has one), then sections from the data: collections, New in, its promises,
 *  Instagram. A section with nothing to show isn't drawn. Reads: shop, content, offers (the layout's), collections, New in, home. */
export default async function Home() {
  const { shop: s, content } = await chrome()
  const hasHome = !!content?.pages.some((p) => p.handle === 'home')
  const [home, cols, fresh] = await Promise.all([
    hasHome ? previewOr<StorePage>('pages/home') : null,
    collections(),
    api<Listing>('filter/page/1?sort=new'),
  ])
  const tiles = (cols?.collections ?? []).slice(0, 8)
  const news = (fresh?.products ?? []).slice(0, 8)
  const ig = instagramHref(s?.social.instagram)
  return (
    <>
      {home ? <HomeBlocks blocks={home.blocks} shop={s} /> : <div className="wrap"><h1 className="sr-only">{s?.name}</h1></div>}
      {tiles.length ? (
        <section className="sec wrap">
          <div className="sec-h"><h2>Shop by category</h2></div>
          <CollectionTiles items={tiles} />
        </section>
      ) : null}
      {news.length ? (
        <section className="sec wrap">
          <div className="sec-h"><h2>New in</h2><Link className="lnk" href="/products" prefetch={false}>View all</Link></div>
          <div className="rail">{news.map((p) => <ProductCard key={p.id} p={p} />)}</div>
        </section>
      ) : null}
      {s ? <Promises shop={s} /> : null}
      {ig ? (
        <section className="insta">
          <h2>@{s?.social.instagram}</h2>
          <a className="btn ghost sm" href={ig}><Icon name="insta" />Follow on Instagram</a>
        </section>
      ) : null}
      {s?.jsonLd ? <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: s.jsonLd }} /> : null}
    </>
  )
}
