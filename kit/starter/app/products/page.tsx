import { notFound } from 'next/navigation'
import { api, type Listing } from '@/lib/frrata'
import { ProductCard } from '@/components/card'

export const metadata = { title: 'All products' }

/** Every listed product, newest first (home's "View all"). 1·4 gives it the collection page's filters and page numbers. */
export default async function AllProducts() {
  const l = await api<Listing>('filter/page/1?sort=new')
  if (!l) notFound()
  return (
    <div className="wrap">
      <div className="h1b"><h1>All products</h1><span className="mut">{l.total} {l.total === 1 ? 'product' : 'products'}</span></div>
      <div className="pad"><div className="grid">{l.products.map((p, i) => <ProductCard key={p.id} p={p} priority={i < 2} />)}</div></div>
    </div>
  )
}
