import Link from 'next/link'
import type { MenuLink, Shop } from '@/lib/frrata'
import { instagramHref, storeHref, whatsappHref } from '@/lib/links'
import { Icon } from './icons'

// The main menu, rendered once (plan § Review fixes). On a phone it is a drawer and its levels go one inside the other;
// on a desktop the same tree is the header's links and a panel under each. No script: `popover` and `popovertarget` open,
// close and (Escape, a tap outside) light-dismiss it, and the browser returns focus to the button that opened it.

/** The header's menu button (a phone). */
export function MenuButton() {
  return <button type="button" className="ib menu-btn" popoverTarget="menu" aria-label="Menu"><Icon name="menu" /></button>
}

export function MainMenu({ items, shop }: { items: MenuLink[]; shop: Shop | null }) {
  const wa = whatsappHref(shop?.social.whatsapp), ig = instagramHref(shop?.social.instagram)
  return (
    <nav id="menu" popover="auto" className="mainnav" aria-label="Main">
      <div className="dr-h">
        <span className="ti">Menu</span>
        <button type="button" className="ib" popoverTarget="menu" popoverTargetAction="hide" aria-label="Close"><Icon name="close" /></button>
      </div>
      <ul className="l1">{items.map((m, i) => <Item key={i} m={m} id={`m${i}`} depth={1} up="Menu" shop={shop} />)}</ul>
      {wa || ig ? (
        <div className="mfoot">
          {wa ? <a href={wa}><Icon name="whatsapp" />WhatsApp</a> : null}
          {ig ? <a href={ig}><Icon name="insta" />Instagram</a> : null}
        </div>
      ) : null}
    </nav>
  )
}

type Entry = { label: string; link: string; children?: Entry[] }

function Item({ m, id, depth, up, shop }: { m: Entry; id: string; depth: number; up: string; shop: Shop | null }) {
  const href = storeHref(m.link, shop)
  if (!href) return null
  const kids = (depth < 3 ? m.children ?? [] : []).filter((k) => storeHref(k.link, shop))
  if (!kids.length) return <li className={`mi d${depth}`}><Link className="mrow" href={href} prefetch={false}>{m.label}</Link></li>
  return (
    <li className={`mi has d${depth}`}>
      <Link className="mrow mrow-d" href={href} prefetch={false}>{m.label}</Link>
      <button type="button" className="mrow mrow-m" popoverTarget={id}>{m.label}<Icon name="chev-r" /></button>
      <div id={id} popover="auto" className={`sub s${depth}`} role="group" aria-label={m.label}>
        <div className="dr-h">
          <button type="button" className="back" popoverTarget={id} popoverTargetAction="hide"><Icon name="chev-l" />{up}</button>
          <button type="button" className="ib" popoverTarget="menu" popoverTargetAction="hide" aria-label="Close"><Icon name="close" /></button>
        </div>
        <p className="ttl">{m.label}</p>
        <Link className="mrow all" href={href} prefetch={false}>View all {m.label.toLowerCase()}<Icon name="arrow-r" /></Link>
        <ul>{kids.map((k, i) => <Item key={i} m={k} id={`${id}-${i}`} depth={depth + 1} up={m.label} shop={shop} />)}</ul>
      </div>
    </li>
  )
}
