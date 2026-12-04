import Link from 'next/link'
import { chrome, collections, read, type Search } from '@/lib/frrata'
import { ProductCard } from '@/components/card'
import { menuTitles, SearchBar, suggestions } from '@/components/search'
import { CollectionTiles } from '@/components/tiles'

// Never in the title or the metadata, never indexed (plan, Review fixes): the words a shopper typed are theirs.
export const metadata = { title: 'Search', robots: { index: false, follow: true } }

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

/** The words as searched: trimmed, spaces collapsed, lower case, cut at 60; under 2 characters is no search. */
const clean = (v: string | string[] | undefined) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').toLowerCase().slice(0, 60).trim() : '')

/** /search?q=. One read of the store's search; the suggestions are collection and menu titles already on the page. A busy
 *  search (429) says so on its own. Search has no pages: the API answers up to 48 products. */
export default async function SearchPage({ searchParams }: Props) {
  const q = clean((await searchParams).q)
  const { menu } = await chrome()
  const cols = await collections()
  const options = suggestions([...(cols?.collections ?? []).map((c) => c.title), ...menuTitles(menu)])
  let found: Search | null = null
  let busy = false
  if (q.length >= 2) {
    try { found = await read<Search>(`search?${new URLSearchParams({ q })}`) } catch (e) { if (/429/.test(String(e))) busy = true; else throw e }
  }
  const tiles = (cols?.collections ?? []).slice(0, 8)
  return (
    <>
      <SearchBar q={q} options={options} />
      {busy ? (
        <div className="mid"><h1 className="h2">Search is busy.</h1><p className="mut">Try again in a minute.</p></div>
      ) : found?.products.length ? (
        <div className="wrap">
          <div className="h1b"><h1>Results for “{q}”</h1><span className="mut">{found.products.length} {found.products.length === 1 ? 'product' : 'products'}</span></div>
          <div className="pad"><div className="grid g3">{found.products.map((p, i) => <ProductCard key={p.id} p={p} priority={i === 0} />)}</div></div>
        </div>
      ) : (
        <>
          {q.length >= 2 ? <div className="mid short"><h1 className="h2">No results for “{q}”.</h1><p className="mut">Check the spelling or pick a category.</p></div> : <div className="mid short"><h1 className="h2">Search the shop</h1></div>}
          {tiles.length ? <section className="sec wrap"><div className="sec-h"><h2>Shop by category</h2></div><CollectionTiles items={tiles} /></section> : null}
          {!tiles.length && q.length >= 2 ? <div className="mid"><Link className="btn" href="/" prefetch={false}>Back to home</Link></div> : null}
        </>
      )}
    </>
  )
}
