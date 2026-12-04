import Link from 'next/link'
import type { Content, MenuLink, Shop } from '@/lib/frrata'
import { instagramHref, mailHref, storeHref, telHref, whatsappHref } from '@/lib/links'
import { Icon } from './icons'

/** The footer's link columns and contact buttons (the legal block is the layout's own), as drawn: "Shop" from the main menu,
 *  then the footer menu's own columns (an entry with links under it is a column with that heading; plain entries share one
 *  column with no heading), then "About": the shop's own pages (not its home page) and its questions. */
export function FooterColumns({ shop, content, menu }: { shop: Shop | null; content: Content | null; menu: MenuLink[] }) {
  const footer = content?.menus.footer
  const groups: { label: string | null; links: { label: string; link: string }[] }[] = []
  if (menu.length) groups.push({ label: 'Shop', links: menu.slice(0, 8).map((m) => ({ label: m.label, link: m.link })) })
  if (footer?.length) {
    const loose = footer.filter((m) => !m.children?.length).map((m) => ({ label: m.label, link: m.link }))
    for (const m of footer) if (m.children?.length) groups.push({ label: m.label, links: m.children.map((c) => ({ label: c.label, link: c.link })) })
    if (loose.length) groups.push({ label: null, links: loose })
  }
  const about = (content?.pages ?? []).filter((p) => p.handle !== 'home' && p.kind !== 'faq').slice(0, 6).map((p) => ({ label: p.title, link: `/pages/${p.handle}` }))
  if (content?.pages.some((p) => p.kind === 'faq')) about.push({ label: 'Questions', link: '/faq' })
  if (about.length) groups.push({ label: 'About', links: about })
  const wa = whatsappHref(shop?.social.whatsapp), ig = instagramHref(shop?.social.instagram)
  const mail = mailHref(shop?.legal.customerCare.email), tel = telHref(shop?.legal.customerCare.phone)
  return (
    <div className="cols">
      {groups.map((g, i) => (
        <div key={i}>
          {g.label ? <h4>{g.label}</h4> : null}
          <ul>{g.links.map((l, j) => { const href = storeHref(l.link, shop); return href ? <li key={j}><Link href={href} prefetch={false}>{l.label}</Link></li> : null })}</ul>
        </div>
      ))}
      {wa || ig || mail || tel ? (
        <div className="soc-wrap">
          <div className="soc">
            {wa ? <a href={wa}><Icon name="whatsapp" />WhatsApp</a> : null}
            {ig ? <a href={ig}><Icon name="insta" />Instagram</a> : null}
            {mail ? <a href={mail}><Icon name="mail" />Email</a> : null}
            {tel ? <a href={tel}><Icon name="phone" />Call</a> : null}
          </div>
        </div>
      ) : null}
    </div>
  )
}
