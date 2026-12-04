import Link from 'next/link'
import type { Collection } from '@/lib/frrata'
import { Icon } from './icons'
import { Photo } from './photo'

/** Collection tiles: the collection's own picture (none: a plain block) and its title. */
export function CollectionTiles({ items }: { items: Collection[] }) {
  return (
    <div className="tiles">
      {items.map((c) => (
        <Link key={c.handle} href={`/collections/${c.handle}`} className="tile" prefetch={false}>
          <div className="im"><Photo image={c.image ?? null} sizes="(max-width: 899px) 50vw, 25vw" /></div>
          <span>{c.title}<Icon name="chev-r" /></span>
        </Link>
      ))}
    </div>
  )
}
