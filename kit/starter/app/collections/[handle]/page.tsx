import { notFound } from 'next/navigation'
import { api, type Collection, type Listing } from '@/lib/frrata'
import { ProductCard } from '@/components/card'

/** A collection, in the store's own order (1·4 adds sort, filters and page numbers). */
export default async function CollectionPage({ params }: { params: Promise<{ handle: string }> }) {
  const { handle } = await params
  const c = await api<Listing & { collection: Collection }>(`collections/${encodeURIComponent(handle)}/page/1`)
  if (!c) notFound()
  return (
    <div className="wrap">
      <div className="h1b"><h1>{c.collection.title}</h1><span className="mut">{c.total} {c.total === 1 ? 'product' : 'products'}</span></div>
      <div className="pad"><div className="grid">{c.products.map((p, i) => <ProductCard key={p.id} p={p} priority={i === 0} />)}</div></div>
    </div>
  )
}
