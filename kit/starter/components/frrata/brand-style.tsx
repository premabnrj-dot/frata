import type { Brand } from '@/lib/frrata'

// <BrandStyle brand={shop.brand} />: the store's brand record as CSS variables on :root, the type scale, and the brand's
// two Google Fonts families. Put it once in app/layout.tsx. Every colour and font in this site's CSS reads these variables
// (npm run check fails a hex colour, rgb(), hsl() or a font family anywhere else). The brand changes them in Console › Brand.
// The defaults below are only for a store with no brand record yet: they are not the brand's look.
//
// The page is always white (--page, owner call 5, 2026-12-04): the brand's `background` is never painted on it, so a
// photo, a price and a struck price read the same on every shop. The brand colours are for accents, text and controls, and
// each is checked against that white page: text, secondary text and the accent need 4.5:1, a control's edge 3:1; one that
// falls short is replaced by the default below, never shown.
//
// Fonts: a store with no brand record gets Fraunces for headings and Inter Tight for body, self-hosted by next/font
// (components/frrata/fonts.ts, whose class sets --font-default-headings and --font-default-body on <html>). A brand's own
// fonts come from Google's stylesheet, weights 400 and 600, with a preconnect to both hosts.

export const PAGE = '#FFFFFF'
const DEFAULT: Brand['colours'] = { background: '#FFFFFF', panel: '#F6F5F3', text: '#171615', secondaryText: '#67625C', accent: '#171615', onAccent: '#FFFFFF',
  controlEdge: '#8F8A84', hairline: '#E3E1DD', success: '#1A6B43', warning: '#85500B', error: '#A82828' }
const FIELD: Record<string, number> = { compact: 44, standard: 48, roomy: 52 }
const SAFE_FAMILY = /^[A-Za-z0-9 ]{1,60}$/
const SAFE_HEX = /^#[0-9A-F]{6}$/

/** The type scale (mockup § Type): size, line height, tracking. Weights are 400, 500 and 600. Prices use tabular figures
 *  (globals.css). 56 is the desktop hero and the collection's desktop title. */
export const TYPE_SCALE = [[12, 1.4, '.08em'], [14, 1.45, '0'], [16, 1.5, '0'], [20, 1.3, '0'], [28, 1.15, '-.015em'], [40, 1.1, '-.02em'], [56, 1.02, '-.03em']] as const

// WCAG 2.x contrast, the same formula as Frrata's own (src/domains/colour/contrast.ts), kept here because a site is standalone.
const channel = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4 }
const luminance = (hex: string) => { const n = parseInt(hex.slice(1), 16); return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255) }
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p) as [number, number]
  return (x + 0.05) / (y + 0.05)
}

/** The brand's colours as this site shows them: valid hex only, then each held to its contrast on the white page. */
export function shownColours(brand: Brand | null | undefined): Brand['colours'] {
  const c = { ...DEFAULT, ...(brand ? Object.fromEntries(Object.entries(brand.colours).filter(([, v]) => typeof v === 'string' && SAFE_HEX.test(v))) : {}) } as Brand['colours']
  if (contrast(c.text, PAGE) < 4.5) c.text = DEFAULT.text
  if (contrast(c.secondaryText, PAGE) < 4.5) c.secondaryText = DEFAULT.secondaryText
  if (contrast(c.controlEdge, PAGE) < 3) c.controlEdge = DEFAULT.controlEdge
  // The accent is text, a link and a button's fill at once: it must read on white, and its words on it must read on it.
  if (contrast(c.accent, PAGE) < 4.5) { c.accent = DEFAULT.accent; c.onAccent = DEFAULT.onAccent }
  else if (contrast(c.onAccent, c.accent) < 4.5) c.onAccent = contrast(PAGE, c.accent) >= contrast(DEFAULT.text, c.accent) ? PAGE : DEFAULT.text
  return c
}

const family = (f: string, fallback: string) => (SAFE_FAMILY.test(f) ? `'${f}', ${fallback}` : fallback)
const fontsHref = (b: Brand) => {
  const fams = [...new Set([b.fonts.headings, b.fonts.body])].filter((f) => SAFE_FAMILY.test(f))
  return fams.length ? `https://fonts.googleapis.com/css2?${fams.map((f) => `family=${encodeURIComponent(f).replace(/%20/g, '+')}:wght@400;600`).join('&')}&display=swap` : null
}

export function BrandStyle({ brand }: { brand: Brand | null | undefined }) {
  const c = shownColours(brand)
  const radius = brand && Number.isInteger(brand.radius) && brand.radius >= 0 && brand.radius <= 64 ? brand.radius : 8
  const d = brand?.density ?? 'standard'
  const field = Object.hasOwn(FIELD, d) ? FIELD[d]! : 48
  const type = TYPE_SCALE.map(([px, lh, ls]) => `--t-${px}:${px}px;--lh-${px}:${lh};--ls-${px}:${ls};`).join('')
  const css = `:root{--page:${PAGE};--brand-background:${c.background};--brand-panel:${c.panel};--brand-text:${c.text};--brand-secondary-text:${c.secondaryText};` +
    `--brand-accent:${c.accent};--brand-on-accent:${c.onAccent};--brand-control-edge:${c.controlEdge};--brand-hairline:${c.hairline};` +
    `--brand-success:${c.success};--brand-warning:${c.warning};--brand-error:${c.error};--brand-radius:${radius}px;--brand-field:${field}px;` +
    `--brand-headings:${brand ? family(brand.fonts.headings, 'Georgia, serif') : 'var(--font-default-headings), Georgia, serif'};` +
    `--brand-body:${brand ? family(brand.fonts.body, 'system-ui, sans-serif') : 'var(--font-default-body), system-ui, sans-serif'};${type}}`
  const href = brand ? fontsHref(brand) : null
  return (
    <>
      {href && <link rel="preconnect" href="https://fonts.googleapis.com" />}
      {href && <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />}
      {href && <link rel="stylesheet" href={href} />}
      <style>{css}</style>
    </>
  )
}
