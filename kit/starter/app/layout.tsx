import './globals.css'
import Link from 'next/link'
import { shop } from '@/lib/frrata'
import { Landing } from '@/components/landing'
import { BrandStyle } from '@/components/frrata/brand-style'
import { Logo } from '@/components/frrata/logo'
import { defaultFontsClass } from '@/components/frrata/fonts'
import { IconSprite } from '@/components/icons'

// Every page reads the store when asked (the reads themselves are cached 60 s, lib/frrata.ts), so a build needs no key
// and a preview deploy without one still builds.
export const dynamic = 'force-dynamic'

// Only the production deployment is indexed (app/robots.ts says the same in robots.txt).
export async function generateMetadata() {
  const s = await shop()
  return { title: s?.name ?? 'Store', description: s?.tagline, ...(process.env.VERCEL_ENV === 'production' ? {} : { robots: { index: false, follow: false } }) }
}

/** Every page: the store's name and bag; the legal block India's E-Commerce Rules ask for, from the API at runtime. */
export default async function Layout({ children }: { children: React.ReactNode }) {
  const s = await shop()
  return (
    <html lang="en-IN" className={s?.brand ? undefined : defaultFontsClass}>
      <head><BrandStyle brand={s?.brand} /></head>
      <body>
        <IconSprite />
        <Landing />
        <header className="top"><Link href="/" className="brand" prefetch={false}><Logo brand={s?.brand} name={s?.name ?? 'Store'} fallback={s?.logo ?? null} /></Link><nav><Link href="/bag" prefetch={false}>Bag</Link></nav></header>
        <main>{children}</main>
        {s ? (
          <footer className="legal">
            <span>{s.legal.legalName} · {s.legal.address}</span>
            <span>Customer care: {s.legal.customerCare.email} · {s.legal.customerCare.phone}</span>
            <span>Grievance officer: {s.legal.grievanceOfficer.name}, {s.legal.grievanceOfficer.role} · {s.legal.grievanceOfficer.email} · {s.legal.grievanceOfficer.phone}</span>
            <span>{s.policies.map((p, i) => <span key={p.kind}>{i ? ' · ' : ''}<a href={p.url}>{p.title}</a></span>)} · <Link href="/faq" prefetch={false}>Questions</Link></span>
          </footer>
        ) : null}
      </body>
    </html>
  )
}
