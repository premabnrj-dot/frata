import { notFound, permanentRedirect } from 'next/navigation'
import { collections, facets, read, type Collection, type Listing } from '@/lib/frrata'
import { apiQuery, applied, hrefFor, inFacets, parseQuery, type Query } from '@/lib/query'
import { ListingView } from '@/components/listing'

type Props = { params: Promise<{ handle: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }
type Read = { collection: Collection; list: Listing; jsonLd?: string; q: Query }

/** The collection's own page when nothing is filtered or sorted (it carries the collection too); a filtered or sorted one is
 *  the filter read (`filter/page/{n}?collection=…`) with the collection from the store's list. Bad values read nothing. */
async function load(handle: string, sp: Record<string, string | string[] | undefined>): Promise<Read | null> {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(handle) || handle.length > 100) return null
  const q = parseQuery(sp)
  if (!q) return null
  if (applied(q) || q.sort !== 'featured') {
    const f = await facets()
    if (!inFacets(q, f)) return null
    const [l, all] = await Promise.all([read<Listing>(`filter/page/${q.page}${apiQuery(q, handle)}`), collections()])
    const collection = all?.collections.find((c) => c.handle === handle)
    return l && collection ? { collection, list: l, q } : null
  }
  const c = await read<Listing & { collection: Collection; jsonLd?: string }>(`collections/${handle}/page/${q.page}`)
  return c ? { collection: c.collection, list: c, jsonLd: c.jsonLd, q } : null
}

export async function generateMetadata({ params, searchParams }: Props) {
  const r = await load((await params).handle, await searchParams)
  if (!r) return {}
  return { title: r.collection.seo.title || r.collection.title, description: r.collection.seo.description || undefined, ...(applied(r.q) || r.q.sort !== 'featured' ? { robots: { index: false, follow: true } } : {}) }
}

export default async function CollectionPage({ params, searchParams }: Props) {
  const { handle } = await params
  const r = await load(handle, await searchParams)
  if (!r) notFound()
  if (r.collection.handle !== handle) permanentRedirect(hrefFor(`/collections/${r.collection.handle}`, r.q)) // a renamed collection answers with its current handle
  const f = await facets()
  return (
    <>
      <ListingView title={r.collection.title} description={r.collection.description} base={`/collections/${handle}`} q={r.q} f={f} list={r.list} />
      {r.jsonLd ? <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: r.jsonLd }} /> : null}
    </>
  )
}
