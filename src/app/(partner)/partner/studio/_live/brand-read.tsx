import { Empty } from '@/components/ui/empty'
import { COLOUR_ROLES, DENSITY_NAMES, FONT_NAMES, ROLE_NAMES, type BrandRecord, type ColourRole } from '@/domains/brand/record'

// Design until hosting (V3a R7; Deviations): the store's brand record as it is now, what Apply changes, read-only, as the
// Studio screen draws it (mockup 2026-12-02 Design: one row each for Colours, Headings, Body, Corners and Spacing). The
// Colours row holds the four main colours as drawn; the record has eleven, so "+7 more" opens every colour with its
// value (a native disclosure: no script). The logo, which Apply also changes, is a row of its own when the store has
// one. Drawn on the server and handed to the live screen as a node, so the record's names stay out of the page's script.

/** The four the mockup draws in the row: the accent, the ground, the panel and the text. */
const MAIN: readonly ColourRole[] = ['accent', 'bg', 'panel', 'text']

export function BrandRead({ brand }: { brand: BrandRecord | null }) {
  if (!brand) return <Empty title="No brand yet" />
  const line = 'flex min-h-10 items-center justify-between gap-2.5'
  const row = (label: string, value: React.ReactNode) => (
    <div className={`${line} border-b border-line-soft last:border-b-0`}><span className="text-muted-foreground">{label}</span>{value}</div>
  )
  const swatch = (r: ColourRole, named: boolean) => <i {...(named ? { role: 'img', 'aria-label': `${ROLE_NAMES[r]} ${brand.palette[r]}` } : { 'aria-hidden': true })} style={{ background: brand.palette[r] }} className="size-5.5 shrink-0 rounded-sm border border-border" />
  const rest = COLOUR_ROLES.length - MAIN.length
  return (
    <div className="grid content-start">
      <details className="group border-b border-line-soft">
        <summary className={`${line} cursor-pointer list-none rounded-sm outline-none focus-visible:ring-3 focus-visible:ring-halo [&::-webkit-details-marker]:hidden`}>
          <span className="text-muted-foreground">Colours</span>
          <span className="flex items-center gap-1.5">
            {MAIN.map((r) => <span key={r} className="flex">{swatch(r, true)}</span>)}
            <span className="ml-1 text-small text-link tabular-nums group-open:hidden">+{rest} more</span>
            <span className="ml-1 hidden text-small text-link group-open:inline">Show fewer</span>
          </span>
        </summary>
        <ul className="grid gap-1.5 pb-2.5">
          {COLOUR_ROLES.map((r) => (
            <li key={r} className="flex items-center gap-2.5">{swatch(r, false)}<span className="min-w-0 flex-1">{ROLE_NAMES[r]}</span><span className="font-mono text-small text-muted-foreground">{brand.palette[r]}</span></li>
          ))}
        </ul>
      </details>
      {brand.logos.main ? row('Logo', <img alt="The store’s logo" src={brand.logos.main} className="h-7 max-w-32 object-contain" />) : null}
      {row('Headings', <span>{FONT_NAMES[brand.display]}</span>)}
      {row('Body', <span>{FONT_NAMES[brand.body]}</span>)}
      {row('Corners', <span>{brand.radius} px</span>)}
      {row('Spacing', <span>{DENSITY_NAMES[brand.density]}</span>)}
    </div>
  )
}
