import { Empty } from '@/components/ui/empty'
import { COLOUR_ROLES, DENSITY_NAMES, FONT_NAMES, ROLE_NAMES, type BrandRecord } from '@/domains/brand/record'

// Design until hosting (V3a R7; Deviations): the store's brand record as it is now, what Apply changes, read-only, as the
// Studio screen draws it (mockup 2026-12-02 Design: one row each for Colours, Headings, Body, Corners and Spacing). The
// logo, which Apply also changes, is a row of its own when the store has one. Drawn on the server and handed to the
// live screen as a node, so the record's names stay out of the page's script.

export function BrandRead({ brand }: { brand: BrandRecord | null }) {
  if (!brand) return <Empty title="No brand yet" />
  const row = (label: string, value: React.ReactNode) => (
    <div className="flex min-h-10 items-center justify-between gap-2.5 border-b border-line-soft last:border-b-0"><span className="text-muted-foreground">{label}</span>{value}</div>
  )
  return (
    <div className="grid content-start">
      {row('Colours', <span className="flex gap-1.5">{COLOUR_ROLES.map((r) => <i key={r} role="img" aria-label={`${ROLE_NAMES[r]} ${brand.palette[r]}`} style={{ background: brand.palette[r] }} className="size-5.5 rounded-sm border border-border" />)}</span>)}
      {brand.logos.main ? row('Logo', <img alt="The store’s logo" src={brand.logos.main} className="h-7 max-w-32 object-contain" />) : null}
      {row('Headings', <span>{FONT_NAMES[brand.display]}</span>)}
      {row('Body', <span>{FONT_NAMES[brand.body]}</span>)}
      {row('Corners', <span>{brand.radius} px</span>)}
      {row('Spacing', <span>{DENSITY_NAMES[brand.density]}</span>)}
    </div>
  )
}
