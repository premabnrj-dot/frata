import Link from 'next/link'
import { Sparkline } from '@/components/charts/sparkline'
import { Gauge } from '@/components/charts/gauge'
import { NoMatch } from '@/components/ui/empty'
import { DataTableRow, Td } from '@/components/data/data-table'
import { Section } from '@/components/layout/section'
import { Badge, Tag } from '@/components/ui/badge'
import { button } from '@/components/ui/button'
import { surfaceLabel, bandWords, msWords, percentWords, TONE_BADGE, TONE_WORDS, type PageRow, type PeriodKey, type SurfaceCard } from '@/domains/admin/speed-view'
import { formatCount } from '@/lib/format'
import { NeedsBand } from '../../_components/needs-band'
import { CardTable, Figs, speedHref, ToneBadge } from './parts'

// Overview (mockup § 1): the outside-target band, four surface cards, four figures, the slowest pages.

function SurfaceCardView({ c }: { c: SurfaceCard }) {
  return (
    <Section ariaLabel={c.name} className="grid min-w-0 content-start gap-2 space-y-0 md:!p-4">
      <div className="flex items-center gap-2">
        <h2 className="mr-auto text-sm font-semibold">{c.name}</h2>
        <Badge tone={TONE_BADGE[c.tone]}>{TONE_WORDS[c.tone]}</Badge>
      </div>
      <p className="font-num text-stat font-semibold">
        {c.value ?? '—'}
        <small className="block text-label font-medium text-muted-foreground">{c.caption}</small>
      </p>
      {c.at !== null
        ? <Gauge value={c.at} good={c.goodMs} limit={c.limitMs} label={`${c.caption} ${c.value}, target ${c.good}, limit ${c.limit}`} />
        : <div className="h-2.5 rounded-full bg-line-soft" aria-hidden="true" />}
      <p className="flex flex-wrap gap-x-3.5 gap-y-1 text-small text-muted-foreground"><span>Target {c.good}</span><span>Limit {c.limit}</span></p>
      {c.trend.length > 1 ? <Sparkline values={c.trend} /> : <div className="h-6" aria-hidden="true" />}
      <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-2.5 gap-y-1 text-sm">
        <dt className="text-muted-foreground">INP p75</dt><dd className="text-right font-num">{c.inp}</dd>
        <dt className="text-muted-foreground">Server p95</dt><dd className="text-right font-num">{c.serverP95}</dd>
        <dt className="text-muted-foreground">Inside target</dt><dd className="text-right font-num">{c.inside}</dd>
      </dl>
    </Section>
  )
}

export function Overview({ cards, slowest, clicks, inside, server, statement, period, periodWords }: {
  cards: SurfaceCard[]; slowest: PageRow[]; clicks: number; inside: number | null
  server: PageRow | null; statement: { mean: string; name: string } | null; period: PeriodKey; periodWords: string
}) {
  const outside = cards.filter((c) => c.tone === 'outside')
  return (
    <div className="space-y-4">
      {outside.length ? <NeedsBand title={bandWords(outside.length)} line={`· ${outside.map((c) => c.name).join(' · ')}`}
        action={<Link href={speedHref({ tab: 'pages', state: 'outside', period: period === '28d' ? undefined : period })} className={button({ variant: 'secondary', size: 'sm' })}>Show pages</Link>} /> : null}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{cards.map((c) => <SurfaceCardView key={c.surface} c={c} />)}</div>
      <Figs items={[
        { label: 'Clicks measured', value: formatCount(clicks), note: periodWords },
        { label: 'Inside target', value: percentWords(inside), note: 'target 95 %' },
        { label: 'Server p95', value: server ? msWords(server.serverP95) : '—', note: server ? server.name.replace(' › ', ' ') : 'Last 24 hours' },
        { label: 'Slowest statement mean', value: statement?.mean ?? '—', note: statement ? statement.name : 'Database' },
      ]} />
      <Section flush title="Slowest pages" action={<Tag>click to content, p75</Tag>} ariaLabel="Slowest pages">
        {slowest.length ? null : <div className="p-4"><NoMatch title="No page has enough clicks yet" /></div>}
        <CardTable label="Slowest pages" head={<><th scope="col">Page</th><th scope="col" className="!text-right">Clicks</th><th scope="col" className="!text-right">p75</th><th scope="col" className="!text-right">p95</th><th scope="col" className="!text-right">Target</th></>}>
          {slowest.map((r) => (
            <DataTableRow key={r.key}>
              <Td cell="a"><Link data-row-link prefetch={false} href={speedHref({ tab: 'pages', open: r.key, period: period === '28d' ? undefined : period })} className="grid min-h-6 font-medium hover:underline">{r.name}</Link><span className="block text-label text-muted-foreground">{surfaceLabel(r.surface)}</span></Td>
              <Td cell="hide" className="text-right font-num">{formatCount(r.clickN)}</Td>
              <Td cell="b" className="text-right font-num">{msWords(r.clickP75)}</Td>
              <Td cell="hide" className="text-right font-num">{msWords(r.clickP95)}</Td>
              <Td cell="d" className="text-right"><ToneBadge tone={r.tone} short /></Td>
            </DataTableRow>
          ))}
        </CardTable>
      </Section>
    </div>
  )
}
