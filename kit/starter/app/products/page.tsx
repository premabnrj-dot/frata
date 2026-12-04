import { notFound } from 'next/navigation'
import { facets, read, type Listing } from '@/lib/frrata'
import { apiQuery, applied, inFacets, parseQuery } from '@/lib/query'
import { ListingView } from '@/components/listing'

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

export async function generateMetadata({ searchParams }: Props) {
  const q = parseQuery(await searchParams)
  return { title: 'All products', ...(q && (applied(q) || q.sort !== 'featured') ? { robots: { index: false, follow: true } } : {}) }
}

/** Every listed product (home's "View all"), with the collection page's filters, sort and page numbers. */
export default async function AllProducts({ searchParams }: Props) {
  const q = parseQuery(await searchParams)
  if (!q) notFound()
  const f = await facets()
  if (!inFacets(q, f)) notFound()
  const list = await read<Listing>(`filter/page/${q.page}${apiQuery(q)}`)
  if (!list) notFound()
  return <ListingView title="All products" base="/products" q={q} f={f} list={list} />
}
