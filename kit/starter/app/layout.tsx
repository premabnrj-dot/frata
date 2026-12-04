import './globals.css'
import Link from 'next/link'
import { chrome } from '@/lib/frrata'
import { Landing } from '@/components/landing'
import { BrandStyle } from '@/components/frrata/brand-style'
import { Logo } from '@/components/frrata/logo'
import { Icon, IconSprite } from '@/components/icons'
import { Announce } from '@/components/announce'
import { StatusBand } from '@/components/status-band'
import { MainMenu, MenuButton } from '@/components/menu'
import { FooterColumns } from '@/components/footer'
import { BagButton } from '@/components/bag-button'
import { BagDrawerLoader } from '@/components/bag-drawer-loader'
import { bagWords } from '@/lib/words'

// Every page reads the store when asked (the reads themselves are cached 60 s, lib/frrata.ts), so a build needs no key
// and a preview deploy without one still builds.
export const dynamic = 'force-dynamic'

// Only the production deployment is indexed (app/robots.ts says the same in robots.txt).
export async function generateMetadata() {
  const { shop: s } = await chrome()
  return {
    title: { default: s?.seo.title || s?.name || 'Store', template: `%s | ${s?.name ?? 'Store'}` }, description: s?.seo.description || s?.tagline,
    ...(process.env.VERCEL_ENV === 'production' ? {} : { robots: { index: false, follow: false } }),
  }
}

/** Every page: the announcement bar, header, menu, footer; the legal block India's E-Commerce Rules ask for, from the API at runtime. */
export default async function Layout({ children }: { children: React.ReactNode }) {
  const { shop: s, content, offers, menu } = await chrome()
  return (
    <html lang="en-IN">
      <head><BrandStyle brand={s?.brand} /></head>
      <body>
        <IconSprite />
        <Landing />
        <a className="skip" href="#main">Skip to content</a>
        <StatusBand shop={s} />
        <Announce content={content} offers={offers} shop={s} />
        <header className="hd">
          <MenuButton />
          <Link href="/" className="logo" prefetch={false}><Logo brand={s?.brand} name={s?.name ?? 'Store'} fallback={s?.logo ?? null} /></Link>
          <MainMenu items={menu} shop={s} />
          <span className="hr">
            <Link href="/search" prefetch={false} className="ib srch" aria-label="Search"><Icon name="search" /><span>Search</span></Link>
            <BagButton />
          </span>
        </header>
        <main id="main">{children}</main>
        {s ? (
          <footer className="ft">
            <FooterColumns shop={s} content={content} menu={menu} />
            <div className="legal">
              <span>{s.legal.legalName}</span>
              <span><Icon name="pin" size={16} />{s.legal.address}</span>
              <span>Customer care:</span>
              <span className="cc"><span><Icon name="mail" size={16} />{s.legal.customerCare.email}</span><span><Icon name="phone" size={16} />{s.legal.customerCare.phone}</span></span>
              <span>Grievance officer: {s.legal.grievanceOfficer.name}, {s.legal.grievanceOfficer.role}</span>
              <span className="cc"><span><Icon name="mail" size={16} />{s.legal.grievanceOfficer.email}</span><span><Icon name="phone" size={16} />{s.legal.grievanceOfficer.phone}</span></span>
              <span>{s.policies.map((p, i) => <span key={p.kind}>{i ? ' · ' : ''}<a href={p.url}>{p.title}</a></span>)}{content?.pages.some((p) => p.kind === 'faq') ? <> · <Link href="/faq" prefetch={false}>Questions</Link></> : null}</span>
            </div>
          </footer>
        ) : null}
        {s ? <BagDrawerLoader words={bagWords(s)} /> : null}
      </body>
    </html>
  )
}
