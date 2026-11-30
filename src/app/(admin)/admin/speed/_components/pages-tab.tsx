import { Download } from 'lucide-react'
import Link from 'next/link'
import { ChipLink } from '@/components/data/chip-link'
import { DataTableRow, Td } from '@/components/data/data-table'
import { Facts } from '@/components/data/facts'
import { RecordFrame } from '@/components/data/record-frame'
import { Pager } from '@/components/data/pager'
import { Section } from '@/components/layout/section'
import { Tag } from '@/components/ui/badge'
import { button } from '@/components/ui/button'
import { NoMatch } from '@/components/ui/empty'
import { msWords, pageSlice, percentWords, PAGE_SIZE, SURFACE_FILTERS, speedNumberFor, type PageRow, type PeriodKey } from '@/domains/admin/speed-view'
import type { Surface } from '@/domains/speed/targets'
import { formatCount } from '@/lib/format'
import type { LabPages } from '@/lib/admin/speed-extra'
import { CardTable, speedHref, ToneBadge } from './parts'

// Pages (mockup § 2): filter chips, the table, and a page's side panel (the shared quick look; plan Deviations).

type Q = { period: PeriodKey; surface: Surface | null; outside: boolean; page: number; open: string | null }
const link = (q: Q, over: Partial<Q> & { tab?: string } = {}) => {
  const m = { ...q, ...over }
  return speedHref({ tab: 'pages', period: m.period === '28d' ? undefined : m.period, surface: m.surface ?? undefined, state: m.outside ? 'outside' : undefined, page: m.page > 1 ? String(m.page) : undefined, open: m.open ?? undefined })
}

const PARTS: [keyof LabPages['pages'][string]['parts'], string][] = [['auth', 'Sign-in check'], ['access', 'Access check'], ['connect', 'New connection'], ['database', 'Database'], ['render', 'Render']]

function Panel({ r, lab }: { r: PageRow; lab: LabPages['pages'][string] | null }) {
  const total = lab ? Math.max(1, ...PARTS.map(([k]) => lab.parts[k])) : 1
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2"><ToneBadge tone={r.tone} /><Tag><span className="font-mono">{r.route}</span></Tag></div>
      <dl className="grid grid-cols-2 overflow-hidden rounded-lg border border-border [&>div:last-child]:border-l [&>div]:border-line-soft">
        <div className="grid gap-0.5 px-3.5 py-3"><dt className="text-label font-medium text-muted-foreground">{r.metric === 'lcp' ? 'LCP p75' : 'Click to content p75'}</dt><dd className="font-num text-title font-semibold">{msWords(r.clickP75)}</dd><dd className="text-label text-muted-foreground">target {speedNumberFor(r)}</dd></div>
        <div className="grid gap-0.5 px-3.5 py-3"><dt className="text-label font-medium text-muted-foreground">Server p95</dt><dd className="font-num text-title font-semibold">{msWords(r.serverP95)}</dd><dd className="text-label text-muted-foreground">{r.calls === null ? 'no calls read' : `${formatCount(r.calls)} calls`}</dd></div>
      </dl>
      {lab ? (
        <div className="grid gap-1.5">
          <h3 className="text-sm font-semibold">Where the time went · lab, 10× data</h3>
          {PARTS.map(([k, label]) => (
            <div key={k} className="grid grid-cols-[120px_minmax(0,1fr)_64px] items-center gap-2.5 text-sm">
              <span>{label}</span>
              <span className="block h-2 rounded-sm bg-sunk"><i className={`block h-2 rounded-sm ${k === 'database' || k === 'render' ? 'bg-chart' : 'bg-warn-mark'}`} style={{ width: `${(lab.parts[k] / total) * 100}%` }} /></span>
              <span className="text-right font-num">{msWords(lab.parts[k])}</span>
            </div>
          ))}
        </div>
      ) : null}
      <Facts className="grid-cols-[130px_minmax(0,1fr)]" rows={[
        ...(lab ? [['Statements', <span key="s" className="font-num">{lab.statements} · {lab.repeated} repeated</span>], ['Transactions', <span key="t" className="font-num">{lab.transactions}</span>] as [string, React.ReactNode]] as [string, React.ReactNode][] : []),
        ['Clicks measured', <span key="c" className="font-num">{formatCount(r.clickN)}</span>],
        ['Inside the limit', <span key="i" className="font-num">{percentWords(r.inside)}</span>],
        ['Server p75', <span key="p" className="font-num">{msWords(r.serverP75)} · last 24 hours</span>],
        ['Server errors', <span key="e" className="font-num">{r.errors}{r.timeouts ? ` · ${r.timeouts} timed out` : ''}</span>],
        ...(lab ? [['First-load script', <span key="f" className="font-num">{lab.firstLoadKb.toFixed(1)} kB · limit {lab.budgetKb}</span>] as [string, React.ReactNode]] : []),
      ]} />
    </div>
  )
}

export function PagesTab({ all, rows, counts, q, lab, openRow, prev, next }: {
  all: PageRow[]; rows: PageRow[]; counts: { all: number; bySurface: Record<Surface, number>; outside: number }
  q: Q; lab: LabPages | null; openRow: PageRow | null; prev: PageRow | null; next: PageRow | null
}) {
  const slice = pageSlice(rows, q.page, PAGE_SIZE)
  const keep = { open: null }
  const exportHref = openRow ? `/admin/speed/export?surface=${openRow.surface}&route=${encodeURIComponent(openRow.route)}&period=${q.period}` : ''
  return (
    <div className="space-y-4">
      <nav aria-label="Pages shown" className="flex flex-wrap gap-1.5">
        <ChipLink href={link(q, { surface: null, outside: false, page: 1, ...keep })} current={!q.surface && !q.outside}>All <span className="font-num text-muted-foreground">{counts.all}</span></ChipLink>
        {SURFACE_FILTERS.map(([s, label]) => <ChipLink key={s} href={link(q, { surface: s, outside: false, page: 1, ...keep })} current={q.surface === s && !q.outside}>{label} <span className="font-num text-muted-foreground">{counts.bySurface[s]}</span></ChipLink>)}
        <ChipLink href={link(q, { surface: null, outside: true, page: 1, ...keep })} current={q.outside}>Outside target <span className="font-num text-muted-foreground">{counts.outside}</span></ChipLink>
      </nav>
      {all.length && !rows.length ? <NoMatch title="No pages match" /> : (
        <Section flush ariaLabel="Pages">
          <CardTable label="Pages" head={<><th scope="col">Page</th><th scope="col" className="!text-right max-md:hidden">Calls</th><th scope="col" className="!text-right" title="Last 24 hours">Server p75</th><th scope="col" className="!text-right" title="Last 24 hours">Server p95</th><th scope="col" className="!text-right">Click p75</th><th scope="col" className="!text-right">Target</th></>}>
            {slice.shown.map((r) => (
              <DataTableRow key={r.key} selected={openRow?.key === r.key}>
                <Td cell="a"><Link data-row-link prefetch={false} scroll={false} href={link(q, { open: r.key })} className="grid min-h-6 font-medium hover:underline">{r.name}</Link></Td>
                <Td cell="hide" className="text-right font-num">{r.calls === null ? '—' : formatCount(r.calls)}</Td>
                <Td cell="hide" className="text-right font-num">{msWords(r.serverP75)}</Td>
                <Td cell="hide" className="text-right font-num">{msWords(r.serverP95)}</Td>
                <Td cell="b" className="text-right font-num">{msWords(r.clickP75)}{r.metric === 'lcp' && r.clickP75 !== null ? <span className="text-muted-foreground"> LCP</span> : null}</Td>
                <Td cell="d" className="text-right"><ToneBadge tone={r.tone} /></Td>
              </DataTableRow>
            ))}
          </CardTable>
        </Section>
      )}
      <Pager first={slice.first} shown={slice.shown.length || 1} total={rows.length}
        {...(slice.page > 1 ? { prevHref: link(q, { page: slice.page - 1, open: null }) } : {})} {...(slice.page < slice.pages ? { nextHref: link(q, { page: slice.page + 1, open: null }) } : {})} />
      {openRow ? (
        <RecordFrame title={openRow.name} closeHref={link(q, { open: null })} {...(prev ? { prevHref: link(q, { open: prev.key }) } : {})} {...(next ? { nextHref: link(q, { open: next.key }) } : {})}
          footer={<a href={exportHref} className={button({ variant: 'secondary' })}><Download aria-hidden="true" className="size-4" />Export timings</a>}>
          <Panel r={openRow} lab={lab?.pages[openRow.key] ?? null} />
        </RecordFrame>
      ) : null}
    </div>
  )
}
