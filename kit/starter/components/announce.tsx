import Link from 'next/link'
import type { Content, Offers, Shop } from '@/lib/frrata'
import { storeHref } from '@/lib/links'
import { Icon } from './icons'

type Item = { text: string; link: string | null; scheme: string }

/** The bar above the header: the running offer first, then the shop's announcements. One line; with more than one, a tap
 *  on it opens the rest (a <details>, no script). No timer and no countdown (CCPA dark patterns): an end date only hides it. */
export function Announce({ content, offers, shop }: { content: Content | null; offers: Offers | null; shop: Shop | null }) {
  const now = Date.now()
  const live = (end: string | null) => !end || Date.parse(end) > now
  const items: Item[] = [
    ...(offers?.bar && live(offers.bar.endsAt) ? [{ text: offers.bar.text, link: null, scheme: 'accent' }] : []),
    ...(content?.announcements ?? []).filter((a) => live(a.endsAt)).map((a) => ({ text: a.text, link: a.link, scheme: a.scheme })),
  ]
  if (!items.length) return null
  const one = (i: Item) => { const href = storeHref(i.link, shop); return href ? <Link href={href} prefetch={false}>{i.text}</Link> : <span>{i.text}</span> }
  return (
    <div className="ann" data-scheme={items[0]!.scheme}>
      {items.length > 1 ? (
        <details>
          <summary><span>{items[0]!.text}</span><Icon name="chev-d" size={16} /></summary>
          <ul>{items.slice(1).map((i, n) => <li key={n}>{one(i)}</li>)}</ul>
        </details>
      ) : one(items[0]!)}
    </div>
  )
}
