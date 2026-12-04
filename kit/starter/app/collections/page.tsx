import { notFound } from 'next/navigation'
import { collections } from '@/lib/frrata'
import { CollectionTiles } from '@/components/tiles'

export const metadata = { title: 'Collections' }

/** Every collection of the store as a tile. A store with none has no such page. */
export default async function CollectionsPage() {
  const c = await collections()
  if (!c?.collections.length) notFound()
  return (
    <div className="wrap">
      <div className="h1b"><h1>Collections</h1></div>
      <div className="pad"><CollectionTiles items={c.collections} /></div>
    </div>
  )
}
