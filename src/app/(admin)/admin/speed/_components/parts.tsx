import Link from 'next/link'
import type { ReactNode } from 'react'
import { ChipLink } from '@/components/data/chip-link'
import { DataTable, DataTableBody, DataTableHead } from '@/components/data/data-table'
import { Badge } from '@/components/ui/badge'
import { button } from '@/components/ui/button'
import { PERIODS, PERIOD_WORDS, TONE_BADGE, TONE_WORDS, type PeriodKey, type Tone } from '@/domains/admin/speed-view'
import { NeedsBand } from '../../_components/needs-band'

// The small parts every tab of Admin › Speed shares (mockup docs/mockups/2026-11-29-admin-speed.html).

export const speedHref = (q: Record<string, string | undefined>): string => {
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(q)) if (v) p.set(k, v)
  const s = p.toString()
  return `/admin/speed${s ? `?${s}` : ''}`
}

const SHORT: Record<Tone, string> = { inside: 'Inside', near: 'Near', outside: 'Outside', few: 'Too few clicks' }
/** `short`: the tables' own word (Outside, Near, Inside); a card or panel says the whole (Outside target). */
export function ToneBadge({ tone, short = false }: { tone: Tone; short?: boolean }) {
  return <Badge tone={TONE_BADGE[tone]}>{short ? SHORT[tone] : TONE_WORDS[tone]}</Badge>
}

/** 24 hours · 7 days · 28 days, as links: the period is in the address. */
export function PeriodChips({ period, keep }: { period: PeriodKey; keep: Record<string, string | undefined> }) {
  return (
    <nav aria-label="Period" className="flex flex-wrap gap-1.5">
      {PERIODS.map((p) => <ChipLink key={p} href={speedHref({ ...keep, period: p === '28d' ? undefined : p })} current={p === period}>{PERIOD_WORDS[p]}</ChipLink>)}
    </nav>
  )
}

/** The figures of a tab: one frame, four cells; two by two on a phone. */
export function Figs({ items }: { items: { label: string; value: ReactNode; note: ReactNode }[] }) {
  return (
    <dl className="grid grid-cols-2 overflow-hidden rounded-lg border border-border md:grid-cols-4 [&>div]:border-line-soft [&>div:nth-child(n+3)]:max-md:border-t [&>div:nth-child(even)]:border-l md:[&>div:not(:first-child)]:border-l">
      {items.map((f) => (
        <div key={f.label} data-figure="" className="grid min-w-0 gap-0.5 px-4 py-3.5 max-md:px-3">
          <dt className="text-label font-medium text-muted-foreground">{f.label}</dt>
          <dd className="font-num text-stat font-semibold max-md:text-title">{f.value}</dd>
          <dd className="font-num text-label text-muted-foreground">{f.note}</dd>
        </div>
      ))}
    </dl>
  )
}

/** Vercel isn't connected, and the visits database's two ways of not answering. */
export function Bands({ vercel, visits }: { vercel?: 'not_connected' | null; visits?: 'not_connected' | 'unavailable' | null }) {
  return (
    <>
      {vercel ? <NeedsBand tone="neutral" title="Vercel isn’t connected"
        line="· Page times are missing" action={<Link href="/admin/infrastructure" className={button({ variant: 'secondary', size: 'sm' })}>Open Infrastructure</Link>} /> : null}
      {visits === 'unavailable' ? <NeedsBand tone="bad" title="The visits database didn’t answer" line="· Click times are missing" action={<a href="" className={button({ variant: 'secondary', size: 'sm' })}>Try again</a>} /> : null}
      {visits === 'not_connected' ? <NeedsBand tone="neutral" title="The visits database isn’t connected" line="· Click times are missing" action={<Link href="/admin/infrastructure" className={button({ variant: 'secondary', size: 'sm' })}>Open Infrastructure</Link>} /> : null}
    </>
  )
}

/** A table inside a card: the shared table without its own frame. */
export function CardTable({ label, head, children }: { label: string; head: ReactNode; children: ReactNode }) {
  return <DataTable flush label={label}><DataTableHead>{head}</DataTableHead><DataTableBody>{children}</DataTableBody></DataTable>
}

/** A source that could not be read: its band and the way to try again (a failed read is a band, never a field's error). */
export function ReadFailed({ what }: { what: string }) {
  return <NeedsBand tone="bad" title={`We couldn’t read ${what}`} line="Nothing was changed. Try again in a minute." action={<a href="" className={button({ variant: 'secondary', size: 'sm' })}>Try again</a>} />
}
