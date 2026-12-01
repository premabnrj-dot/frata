import { ChevronLeft } from 'lucide-react'
import Link from 'next/link'
import type { ReactNode } from 'react'

/** The way back to a list (24 px target, rule 19): the one back link every detail page uses. */
export function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className="-ml-1 inline-flex min-h-6 items-center gap-0.5 rounded-sm pr-1 text-label font-medium text-muted-foreground hover:text-foreground">
      <ChevronLeft aria-hidden="true" className="size-4" />{label}
    </Link>
  )
}

/**
 * Every page opens the same way (Neel § Layout · Header and breadcrumbs), in Console, Admin and the partner workspace:
 * a breadcrumb above when the page sits under a list ("Products › Gulabi kurta"; a phone shows "‹ Products"), the title
 * 22/28 (20/26 on a phone) wrapping to two lines then "…" with the full name on hover, its status chip, a meta line of
 * facts (never a sentence of help), then the actions at the right: More, secondaries, the one primary last.
 */
export function PageHeader({ title, actions, back, trail, badges, meta, wideActions = false, loading = false }: {
  title: string
  actions?: ReactNode
  /** The actions may take more than half the row (Analytics' period picker with its words and Make a link, Neel N1b). */
  wideActions?: boolean
  /** The list this page sits under: the breadcrumb's first step. */
  back?: { href: string; label: string }
  /** In place of `back`: the steps above this page, the title left out ("Settings › Checkout"); a phone shows "‹ <the last>". */
  trail?: { href: string; label: string }[]
  badges?: ReactNode
  meta?: ReactNode
  /** A loading.tsx skeleton's header: the title only, and not the page's own mark (`data-page-ready`). */
  loading?: boolean
}) {
  return (
    // data-page-ready marks the page's real content (speed plan 1·2): a soft move's "content" moment is this, never a skeleton.
    <header data-page-ready={loading ? undefined : ''} className="space-y-1.5">
      {trail?.length ? <>
        <nav aria-label="Breadcrumb" className="hidden md:block">
          <ol className="flex min-w-0 items-center gap-1 text-label font-medium text-muted-foreground">
            {trail.map((c, i) => <li key={c.href} className="flex items-center gap-1">{i ? <span aria-hidden="true">›</span> : null}<Link href={c.href} className="inline-flex min-h-6 items-center rounded-sm hover:text-foreground hover:underline">{c.label}</Link></li>)}
          </ol>
        </nav>
        <span className="md:hidden"><BackLink href={trail.at(-1)!.href} label={trail.at(-1)!.label} /></span>
      </> : null}
      {back && !trail?.length && <>
        <nav aria-label="Breadcrumb" className="hidden md:block">
          <ol className="flex min-w-0 items-center gap-1 text-label font-medium text-muted-foreground">
            <li><Link href={back.href} className="inline-flex min-h-6 items-center rounded-sm hover:text-foreground hover:underline">{back.label}</Link></li>
            <li aria-hidden="true">›</li>
            <li aria-current="page" className="min-w-0 truncate">{title}</li>
          </ol>
        </nav>
        <span className="md:hidden"><BackLink href={back.href} label={back.label} /></span>
      </>}
      <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
            <h1 title={title} className="line-clamp-2 min-w-0 font-display text-title font-semibold [overflow-wrap:anywhere]">{title}</h1>
            {badges}
          </div>
          {meta && <div className="text-sm text-muted-foreground">{meta}</div>}
        </div>
        {actions && <div className={`flex min-w-0 max-w-full flex-wrap items-center gap-2 sm:ml-auto sm:justify-end ${wideActions ? 'sm:max-w-[75%]' : 'sm:max-w-[50%]'}`}>{actions}</div>}
      </div>
    </header>
  )
}
