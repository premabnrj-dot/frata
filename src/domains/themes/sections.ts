import { z } from 'zod'
import { ALL_PRODUCT_LAYOUTS, MAX_CARDS, MAX_TABS, PROMISES } from './sections-facts'
import { shopPath } from '../content/path-schema'
import { DesignSectionSchema, ImageSchema, SourceSchema, collectionHandle, productHandle, sectionFields } from '../designs/fill'

// =============================================================================
// FILE: src/domains/themes/sections.ts — the section library's SAVE schemas (shape and limits only).
// Rules (themes plan, architecture review 2026-11-08):
//   - A schema changes only ADDITIVELY: a new optional field with a default, or a new enum value. A breaking change
//     is a new section key. __tests__/fixtures/stored-sections-v*.json must keep parsing (append, never edit).
//   - Shape here; whether a section can be published or shown is readinessOf() (facts, dates, alt text).
//   - Text is plain and length-capped; links are shop paths; nothing here is ever rendered as HTML.
// =============================================================================

// The lists, caps, names and the library's search live in sections-facts.ts, which a browser may load (no zod).
export * from './sections-facts'

// A design's fill, its leaf schemas and the design section live in designs/fill.ts (S7a·7: the page engine and Content
// read them); the section library re-exports them and builds every section from the same fields.
const { id, text, scheme, label, hidden, video, run } = sectionFields
export { AccordionItemSchema, DesignBodySchema, DesignSectionSchema, FillSchema, ImageSchema, SourceSchema, blockId, collectionHandle, fillText, productHandle, type Fill, type ThemeImage } from '../designs/fill'

/** A shop path's zod wrapper: its one home is content/path-schema.ts (S7a·2); the section library keeps the name. */
export { shopPath }
/** Text that is either typed or bound to a shop fact, so the theme shows the shop's own words (and they stay current). */
const bound = (max: number) => z.union([z.object({ from: z.enum(['shopName', 'tagline']) }), z.object({ text: text(max) })])

const button = z.object({ label: text(24), link: shopPath }).nullable().default(null)

export const HeroSchema = z.object({
  id, key: z.literal('hero'), hidden, scheme,
  /** text: words only (Classic) · image_text: words over a photo · split: photo beside words · image: photo only. */
  layout: z.enum(['text', 'image_text', 'split', 'image']).default('text'),
  heading: bound(60),
  text: bound(160).optional(),
  image: ImageSchema.nullable().default(null),
  video,
  button,
  position: z.enum(['bottom_left', 'centre']).default('bottom_left'),
  height: z.enum(['short', 'tall']).default('tall'),
  /** Atelier's arched photo; only where a theme allows it (manifest.allowed.heroMasks). */
  mask: z.enum(['none', 'arch']).default('none'),
  /** Signal 1.2 (S2): a handwritten line above the heading (Caveat), where the theme offers it (allowed.heroScript). */
  script: text(32).optional(),
})

export const CollectionTilesSchema = z.object({
  id, key: z.literal('collection_tiles'), hidden, scheme, label,
  heading: text(40).default(''),
  /** auto: the shop's collections that have products, in title order, first `count` · picked: these, in this order. */
  mode: z.enum(['auto', 'picked']).default('auto'),
  handles: z.array(collectionHandle).max(8).default([]),
  count: z.number().int().min(2).max(8).default(6),
  shape: z.enum(['portrait', 'square', 'circle']).default('portrait'),
})

export const ProductsSchema = z.object({
  id, key: z.literal('products'), hidden, scheme,
  heading: text(40),
  source: SourceSchema,
  count: z.union([z.literal(4), z.literal(8), z.literal(12), z.literal(24)]),
  /** "See all" when the source has more than `count`: only where a page shows the whole list (Shop all, a collection). */
  viewAll: z.boolean().default(true),
  layout: z.enum(ALL_PRODUCT_LAYOUTS).default('grid'),
  label,
  /** layout tabs: the collections, one tab each, by handle (the source is then ignored). */
  tabs: z.array(collectionHandle).max(MAX_TABS).refine((t) => new Set(t).size === t.length, 'Each collection once.').default([]),
})

const band = z.object({ minPaise: z.number().int().min(0).nullable(), maxPaise: z.number().int().positive().nullable() })
export const PriceTilesSchema = z.object({
  id, key: z.literal('price_tiles'), hidden, scheme,
  heading: text(40).default('Shop by budget'),
  /** Under ₹X (min null) · ₹X–₹Y · Above ₹X (max null). Rupees typed, stored paise. */
  bands: z.array(band).min(1).max(4),
})

export const PromisesSchema = z.object({
  id, key: z.literal('promises'), hidden, scheme,
  /** Which facts to show. The words come from the shop's settings, so a promise can't be false. */
  show: z.array(z.enum(PROMISES)).min(1).max(4),
})

export const ImageTextSchema = z.object({
  id, key: z.literal('image_text'), hidden, scheme, label,
  /** Signal 1.2 (S2): `spotlight` = words beside a wide photo or loop on a tile; absent = beside (every older theme).
   *  Offered where a theme lists it (allowed.imageTextLayouts). Optional, so older looks resolve exactly as before. */
  layout: z.enum(['spotlight']).optional(),
  image: ImageSchema.nullable().default(null),
  video,
  heading: text(60),
  text: text(600).default(''),
  button,
  side: z.enum(['left', 'right']).default('left'),
})

export const DropTeaserSchema = z.object({
  id, key: z.literal('drop_teaser'), hidden, scheme,
  heading: text(60),
  /** ISO date-time; the section hides itself once it has passed. */
  at: z.string().datetime({ offset: true }),
  image: ImageSchema.nullable().default(null),
})

export const RichTextSchema = z.object({
  id, key: z.literal('rich_text'), hidden, scheme,
  heading: text(60).default(''),
  /** Paragraphs of runs: the whole rich text a section can hold. Rendered node by node, never as HTML. */
  body: z.array(z.array(run).max(40)).max(12).refine((ps) => ps.flat().reduce((n, r) => n + r.text.length, 0) <= 1200, 'At most 1,200 characters'),
  align: z.enum(['left', 'centre']).default('left'),
})

export const LogosSchema = z.object({
  id, key: z.literal('logos'), hidden, scheme,
  heading: text(40).default('As seen in'),
  images: z.array(ImageSchema).max(8).default([]),
})

/** One photo, up to four pieces pinned on it (themes T2; Editorial 1.1). x and y are percentages of the photo. */
const pin = z.number().min(0).max(100)
export const ShopTheLookSchema = z.object({
  id, key: z.literal('shop_the_look'), hidden, scheme,
  image: ImageSchema.nullable().default(null),
  heading: text(60).default('Shop the look'),
  pieces: z.array(z.object({ handle: productHandle, x: pin, y: pin })).max(4).default([]),
})

/** Signal 1.2 (S2): story cards fanned out, the middle one forward. Lenient (a blank one parses: autosave); fewer than
 *  three cards with photos shows nothing (readiness says so, never blocking). */
export const StoryFanSchema = z.object({
  id, key: z.literal('story_fan'), hidden, scheme, label,
  heading: text(60).default(''),
  text: text(160).default(''),
  cards: z.array(z.object({
    image: ImageSchema.nullable().default(null),
    title: text(40).default(''),
    link: shopPath.nullable().default(null),
  })).max(MAX_CARDS).default([]),
})

/** Signal 1.2 (S2): a full-bleed photo with a small line and a handwritten wordmark ("Made for" · "the long way"). */
export const StatementSchema = z.object({
  id, key: z.literal('statement'), hidden, scheme,
  eyebrow: text(24).default(''),
  wordmark: text(32).default(''),
  image: ImageSchema.nullable().default(null),
})

export const SectionSchema = z.discriminatedUnion('key', [
  HeroSchema, CollectionTilesSchema, ProductsSchema, PriceTilesSchema, PromisesSchema, ImageTextSchema, DropTeaserSchema, RichTextSchema, LogosSchema,
  ShopTheLookSchema, StoryFanSchema, StatementSchema, DesignSectionSchema,
])
export type SectionInstance = z.infer<typeof SectionSchema>
/** A section as written in a manifest or a stored layer: defaults may be left out. */
export type SectionInput = z.input<typeof SectionSchema>
export type SectionKey = SectionInstance['key']
export type SectionOf<K extends SectionKey> = Extract<SectionInstance, { key: K }>
