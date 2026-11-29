import { z } from 'zod'
import { shopPath } from '../content/path-schema'
import { ALL_SECTION_SCHEMES, BLOCK_ID, MAX_TILES } from './fill-facts'

// =============================================================================
// FILE: src/domains/designs/fill.ts — what an owner writes into a design, and the design section that holds it (Theme
// Studio TS0b, TS1b). Cut out of themes/sections.ts in S7a·7 (docs/plans/2026-11-29-s7a-theme-shared-parts.md): the
// page engine and Content read these, and the section library stays in theme code until S4, re-exporting them and
// building its sections from the same fields. Shape and caps only; nothing here is ever rendered as HTML.
// Rules (themes plan, architecture review 2026-11-08):
//   - A schema changes only ADDITIVELY (themes/__tests__/sections-snapshot.test.ts holds the design section's shape).
//   - Text is plain and length-capped; links are shop paths (content/path-schema.ts).
// =============================================================================

// The ids and caps live in fill-facts.ts, which a browser may load (no zod).
export * from './fill-facts'

const id = z.string().regex(/^[a-z0-9-]{1,40}$/)
const text = (max: number) => z.string().max(max)
const scheme = z.enum(ALL_SECTION_SCHEMES).default('paper')
/** A short label above a section's heading (theme Signal: shown as a pill or plain where the theme offers labels). */
const label = text(24).default('')
const hidden = z.boolean().default(false)
/** V1: one of the shop's own videos (a `videos` row, checked to be the shop's at save); shown only where the theme
 *  lists the section in allowed.videoSections, and only once playable. The photo stays: it is the first paint and the
 *  fallback whenever the video can't play. */
const video = z.object({ id: z.string().uuid() }).optional()
const run = z.object({ text: text(600), bold: z.boolean().optional(), italic: z.boolean().optional(), link: shopPath.optional() })
/** The fields every section is built from, a design section's included: one rule each, so the section library
 *  (themes/sections.ts) builds its sections from these and never a copy. */
export const sectionFields = { id, text, scheme, label, hidden, video, run }

/** One handle rule per kind (TS1b: architecture 12): a product's address is 1–100 characters, a collection's 1–80. */
export const productHandle = z.string().regex(/^[a-z0-9-]{1,100}$/)
export const collectionHandle = z.string().regex(/^[a-z0-9-]{1,80}$/)

/** One of the shop's own photos in Blob (the action stores only the URL acceptedBase rebuilt for this shop). */
export const ImageSchema = z.object({
  base: z.string().max(300),
  widths: z.array(z.number().int().positive()).min(1).max(4),
  width: z.number().int().positive(), height: z.number().int().positive(),
  alt: text(160).default(''),
  /** Ticked: empty alt on purpose (a pattern, a texture). Unticked with empty alt blocks publishing. */
  decorative: z.boolean().default(false),
  /** Look v3: the point the photo keeps in view when a section crops it, in % from the left and top (null: centre). */
  focus: z.object({ x: z.number().min(0).max(100), y: z.number().min(0).max(100) }).nullable().default(null),
})
export type ThemeImage = z.infer<typeof ImageSchema>

export const SourceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('newest') }),
  /** Ranked by delivered units over the window (server-side, ids only: ADR-0003). */
  z.object({ kind: z.literal('best_sellers'), days: z.union([z.literal(30), z.literal(90)]).default(90) }),
  z.object({ kind: z.literal('collection'), handle: collectionHandle }),
  z.object({ kind: z.literal('under_price'), maxPaise: z.number().int().positive().max(10_00_000_00) }),
  z.object({ kind: z.literal('on_sale') }),
  /** Sold out a day or more, back in the last 30 days (variants.restocked_at, kept by the database). T2. */
  z.object({ kind: z.literal('back_in_stock') }),
])

/** Theme Studio TS0b: ids of designs and of their blocks; stable across a theme's versions (carry-over by id). Never a
 *  name an object already has (a fill is a record keyed by block id: security review L1). */
const RESERVED_IDS = new Set(['constructor', 'prototype', '__proto__', 'tostring', 'valueof', 'hasownproperty'])
export const blockId = z.string().regex(BLOCK_ID).refine((v) => !RESERVED_IDS.has(v), 'That id is reserved')
/** A design's rich text: Rich text's paragraphs of runs, each run with words (an empty run can't hold a bare link). */
const designRun = run.extend({ text: z.string().min(1).max(600) })
const runChars = (ps: { text: string; link?: string }[][]) => ps.flat().reduce((n, r) => n + r.text.length + (r.link?.length ?? 0), 0)
export const DesignBodySchema = z.array(z.array(designRun).min(1).max(40)).max(12).refine((ps) => runChars(ps) <= 2000, 'At most 2,000 characters')
export const AccordionItemSchema = z.object({ q: text(80), a: text(600) })

const unique = <T,>(xs: T[]) => new Set(xs).size === xs.length

/** What an owner wrote into one block of a design (unknown keys are stripped: what is stored is this parse's output),
 *  tagged with the block's kind (security M2, tenancy HIGH): a fill
 *  only ever lands on a block of its own kind, and every photo is found by its kind (cleanImages). Never a video id:
 *  a design's one video is the section's own `video`; the video block's fill is its poster photo (TS1b). */
export const FillSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('heading'), text: text(60) }),
  z.object({ kind: z.literal('text'), body: DesignBodySchema }),
  z.object({ kind: z.literal('image'), image: ImageSchema.nullable() }),
  z.object({ kind: z.literal('button'), label: text(24), link: shopPath }),
  z.object({ kind: z.literal('accordion'), items: z.array(AccordionItemSchema).max(12) }),
  // TS1b: commerce, video and date. Handles resolve only against this shop's own catalogue (the renderer).
  z.object({ kind: z.literal('product_grid'), source: SourceSchema }),
  z.object({ kind: z.literal('featured_product'), handle: productHandle }),
  z.object({ kind: z.literal('collection_tiles'), mode: z.enum(['auto', 'picked']), handles: z.array(collectionHandle).max(MAX_TILES).refine(unique, 'Each collection once.') }),
  z.object({ kind: z.literal('video'), poster: ImageSchema.nullable() }),
  /** ISO only (no clock in domains): "≤ 400 days ahead" is the save's (designsForSave, with `now`). Null: cleared. */
  z.object({ kind: z.literal('date'), at: z.string().max(32).datetime({ offset: true }).nullable() }),
])
/** Each fill's caps equal its block's (designs.ts uses the same text(), DesignBodySchema and AccordionItemSchema):
 *  keep them equal; a block with tighter limits must re-parse its fill in resolveDesign (security review LOW-3). */
export type Fill = z.infer<typeof FillSchema>
const MAX_FILLS = 40, MAX_FILL_CHARS = 10_000
/** The words (and link paths) a fill holds, piece by piece: counted as characters here, as bytes at the save. */
export function fillText(f: Fill): string[] {
  switch (f.kind) {
    case 'heading': return [f.text]
    case 'text': return f.body.flat().flatMap((r) => [r.text, r.link ?? ''])
    case 'image': return f.image ? [f.image.alt] : []
    case 'button': return [f.label, f.link]
    case 'accordion': return f.items.flatMap((i) => [i.q, i.a])
    case 'product_grid': return f.source.kind === 'collection' ? [f.source.handle] : []
    case 'featured_product': return [f.handle]
    case 'collection_tiles': return f.handles
    case 'video': return f.poster ? [f.poster.alt] : []
    case 'date': return f.at ? [f.at] : []
    default: return f satisfies never
  }
}
const fillChars = (f: Fill) => fillText(f).reduce((n, t) => n + t.length, 0)

/** Theme Studio TS0b: a section whose shape the theme fixes (a design, by id); the owner fills the blocks the theme
 *  marks, by block id. Shape and caps only: whether the design and its blocks exist is the manifest's (resolveDesign). */
export const DesignSectionSchema = z.object({
  id, key: z.literal('design'), hidden, scheme, label,
  design: blockId,
  /** TS1b: the design's one loop (its video block's), a `videos` row of this shop's (cleanVideos); kept only where the
   *  design has exactly one video block and the theme lists `design` in videoSections (designsForSave, resolveTheme). */
  video,
  fill: z.record(blockId, FillSchema)
    .refine((f) => Object.keys(f).length <= MAX_FILLS, `At most ${MAX_FILLS} fields`)
    .refine((f) => Object.values(f).reduce((n, x) => n + fillChars(x), 0) <= MAX_FILL_CHARS, 'At most 10,000 characters in one section')
    .default({}),
})
/** A design section as stored (the section library's SectionOf<'design'> is this very type: a type test holds it). */
export type DesignSection = z.infer<typeof DesignSectionSchema>
