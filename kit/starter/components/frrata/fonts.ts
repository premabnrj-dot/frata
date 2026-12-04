import { Fraunces, Inter_Tight } from 'next/font/google'

// The default fonts, for a store with no brand record (mockup § Type): Fraunces for headings, Inter Tight for body and UI.
// next/font fetches them from Google when the site is BUILT and serves them from this site (latin, the weight axis only,
// no preload, a size-matched fallback so nothing jumps). A build with no route to fonts.googleapis.com fails here: build
// on a host or a computer with the network. A brand's own fonts are not these: <BrandStyle> links Google's stylesheet.
const headings = Fraunces({ subsets: ['latin'], display: 'swap', variable: '--font-default-headings', preload: false, adjustFontFallback: true })
const body = Inter_Tight({ subsets: ['latin'], display: 'swap', variable: '--font-default-body', preload: false, adjustFontFallback: true })

/** The class for <html> when the store has no brand record: it sets --font-default-headings and --font-default-body. */
export const defaultFontsClass = `${headings.variable} ${body.variable}`
