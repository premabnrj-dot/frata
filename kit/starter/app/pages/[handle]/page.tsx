import { notFound } from 'next/navigation'
import { previewOr, shop, type StorePage } from '@/lib/frrata'
import { Blocks } from '@/components/blocks'


/** About, Contact and the store's other pages, block by block (a hidden one only while the brand previews it). */
export default async function Page({ params }: { params: Promise<{ handle: string }> }) {
  const { handle } = await params
  const [page, s] = await Promise.all([previewOr<StorePage>(`pages/${encodeURIComponent(handle)}`), shop()])
  if (!page) notFound()
  return <div className="wrap prose"><h1>{page.title}</h1><Blocks blocks={page.blocks} shop={s} /></div>
}
