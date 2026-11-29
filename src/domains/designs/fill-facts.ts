// =============================================================================
// FILE: src/domains/designs/fill-facts.ts — the half of fill.ts a browser may load: a design's ids and caps, no zod
// (S7a·7, docs/plans/2026-11-29-s7a-theme-shared-parts.md: cut out of themes/sections-facts.ts, which re-exports them
// so the section library keeps its names). fill.ts re-exports everything here.
// =============================================================================

/** Every scheme a section can wear: `signal` (theme Signal) is drawn from the final accent (schemeVars), never stored
 *  in a style. A design section wears one too, so the list lives here; the section library re-exports it. */
export const ALL_SECTION_SCHEMES = ['paper', 'tint', 'ink', 'signal'] as const
export type SectionScheme = (typeof ALL_SECTION_SCHEMES)[number]
/** A design's id and its blocks' ids (Theme Studio TS0b): stable across a theme's versions (carry-over by id). */
export const BLOCK_ID = /^[a-z0-9-]{1,40}$/
/** TS1b: a design shows what the board draws, no more (architecture 2, 4; speed HIGH 2): a product grid 4 pieces,
 *  collection tiles up to 4, a featured product 1. */
export const GRID_PIECES = 4, MAX_TILES = 4
/** How many designs a page may hold (spec § Sections; the section library's MAX_PER_PAGE.design reads it). */
export const MAX_DESIGNS_PER_PAGE = 4
/** What a design's form is given (components/designs/form-ctx.ts, S7a·11) names a theme's product layouts, its promises
 *  and the sections that may carry a loop (a design among them), so the lists live here; the section library
 *  re-exports them. */
export const ALL_PRODUCT_LAYOUTS = ['grid', 'rail', 'tabs'] as const
export type ProductLayout = (typeof ALL_PRODUCT_LAYOUTS)[number]
export const PROMISES = ['cod', 'free_shipping', 'returns', 'dispatch'] as const
/** The sections that may carry a V1 loop (where a theme lists them in allowed.videoSections): one list, read everywhere. */
export const VIDEO_KEYS = ['hero', 'image_text', 'design'] as const
export type VideoKey = (typeof VIDEO_KEYS)[number]
