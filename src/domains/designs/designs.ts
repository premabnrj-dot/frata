import { z } from 'zod'
import { accordionItems, blocksOf, fillFor, fillableOf } from './design-tree'
import { AccordionItemSchema, BLOCK_ID, DesignBodySchema, GRID_PIECES, ImageSchema, MAX_DESIGNS_PER_PAGE, SourceSchema, blockId, type DesignSection, type Fill, type ThemeImage } from './fill'
import { shopPath } from '../content/path-schema'

// =============================================================================
// FILE: src/domains/designs/designs.ts — A DESIGN: a tree of blocks a theme fixes, merged with the owner's words (Theme
// Studio spec § 2; plans docs/plans/2026-11-11-theme-studio-ts0b.md, -ts1.md § TS1b). Cut out of themes/blocks.ts in
// S7a·7 (docs/plans/2026-11-29-s7a-theme-shared-parts.md): the page engine (domains/pages) and Content read these; the
// save's section steps (designsForSave, designProblems, loops) stay in theme code with the section library until S4.
// Three levels, spelt out (no z.lazy): a design's children are Columns, Groups or leaves; Columns hold Groups or
// leaves; Groups hold leaves. Pure: no I/O.
// Rules:
//   - The catalogue changes ADDITIVELY (a new kind or a new optional field); a breaking change is a new kind.
//   - Block and design ids are stable across a theme's versions: an owner's words follow them (carry-over by id).
//   - A theme's own photos are samples: they show in the customizer's preview, never on a shop (architecture 6).
//   - Words a theme marks `example` (a claim: how it's made, a size answer) never reach a shop until the owner writes
//     their own; Publish waits for them (readiness).
// =============================================================================

const word = (max: number) => z.string().min(1).max(max).regex(/^[^<>{}\\]*$/)
/** A block the owner fills: the field's name in the form, and whether the theme's words are only an example. */
const FillMark = z.object({ label: word(40), example: z.literal(true).optional() }).strict()

const HeadingBlock = z.object({ id: blockId, kind: z.literal('heading'), size: z.enum(['s', 'm', 'l']), text: z.string().max(60), fill: FillMark.optional() }).strict()
const TextBlock = z.object({ id: blockId, kind: z.literal('text'), body: DesignBodySchema, fill: FillMark.optional() }).strict()
export const IMAGE_RATIOS = ['4:5', '3:4', '1:1', '16:9'] as const
const ImageBlock = z.object({ id: blockId, kind: z.literal('image'), ratio: z.enum(IMAGE_RATIOS), image: ImageSchema.nullable(), fill: FillMark.optional() }).strict()
const ButtonBlock = z.object({ id: blockId, kind: z.literal('button'), label: z.string().min(1).max(24), link: shopPath, fill: FillMark.optional() }).strict()
const AccordionBlock = z.object({ id: blockId, kind: z.literal('accordion'), items: z.array(AccordionItemSchema).min(1).max(12), fill: FillMark.optional() }).strict()
// TS1b. A product grid shows GRID_PIECES from its source (the theme's default; never a collection: themeCheck); a
// featured product, picked tiles, a video and a date are the owner's to fill (themeCheck: each carries `fill`).
const ProductGridBlock = z.object({ id: blockId, kind: z.literal('product_grid'), source: SourceSchema, fill: FillMark.optional() }).strict()
const FeaturedProductBlock = z.object({ id: blockId, kind: z.literal('featured_product'), fill: FillMark.optional() }).strict()
export const TILE_SHAPES = ['portrait', 'square', 'circle'] as const
const CollectionTilesBlock = z.object({ id: blockId, kind: z.literal('collection_tiles'), mode: z.enum(['auto', 'picked']), shape: z.enum(TILE_SHAPES), fill: FillMark.optional() }).strict()
/** The design's one loop (the section's `video`), over its poster: the owner's photo, or the theme's sample (preview). */
const VideoBlock = z.object({ id: blockId, kind: z.literal('video'), ratio: z.enum(IMAGE_RATIOS), poster: ImageSchema.nullable(), fill: FillMark.optional() }).strict()
/** A drop date ("Drops Fri 14 Nov, 7 pm"; never a ticking count): only the owner sets one, so no date here. */
const DateBlock = z.object({ id: blockId, kind: z.literal('date'), fill: FillMark.optional() }).strict()

const LEAVES = [HeadingBlock, TextBlock, ImageBlock, ButtonBlock, AccordionBlock, ProductGridBlock, FeaturedProductBlock, CollectionTilesBlock, VideoBlock, DateBlock] as const
const LeafSchema = z.discriminatedUnion('kind', [...LEAVES])
const GroupBlock = z.object({ id: blockId, kind: z.literal('group'), children: z.array(LeafSchema).min(1).max(12) }).strict()
const ColumnsBlock = z.object({ id: blockId, kind: z.literal('columns'), phone: z.enum(['stack', 'swipe']), children: z.array(z.discriminatedUnion('kind', [GroupBlock, ...LEAVES])).min(2).max(4) }).strict()

export const DesignSchema = z.object({
  id: blockId,
  name: word(40),
  line: word(80),
  tags: z.array(word(24)).max(8),
  children: z.array(z.discriminatedUnion('kind', [ColumnsBlock, GroupBlock, ...LEAVES])).min(1).max(12),
}).strict()
export type Design = z.infer<typeof DesignSchema>
export type DesignInput = z.input<typeof DesignSchema>
export type LeafBlock = z.infer<typeof LeafSchema>
export type Block = Design['children'][number]
export type BlockKind = Block['kind']

export const MAX_DESIGNS = 30, MAX_DESIGN_BLOCKS = 40
/** TS1b: the kinds that draw product cards or collection tiles (≤ 2 such designs a page), and the media kinds. */
export const COMMERCE_KINDS: readonly BlockKind[] = ['product_grid', 'featured_product', 'collection_tiles']
/** Per page, across every design on it (speed review 2026-11-11): blocks, owner words in UTF-8 bytes, photos. */
export const PAGE_LIMITS = { blocks: 100, textBytes: 24_000, photos: 12 } as const

// --- Resolving: the theme's design and the owner's words, merged ---------------------------------------------------

export type RNode =
  | { kind: 'heading'; id: string; size: 's' | 'm' | 'l'; text: string; level: 2 | 3; example?: true }
  | { kind: 'text'; id: string; body: z.infer<typeof DesignBodySchema>; example?: true }
  | { kind: 'image'; id: string; ratio: (typeof IMAGE_RATIOS)[number]; image: ThemeImage; sample?: true; eager?: true }
  | { kind: 'button'; id: string; label: string; link: string }
  | { kind: 'accordion'; id: string; items: { q: string; a: string; example?: true }[] }
  /** `eager`: how many of its first cards load ahead (the design opens the page). */
  | { kind: 'product_grid'; id: string; source: z.infer<typeof SourceSchema>; eager?: number }
  /** `handle` null only in the preview: no piece picked yet, the renderer shows the newest, marked. */
  | { kind: 'featured_product'; id: string; handle: string | null; eager?: true }
  /** `handles` null: auto (the shop's collections with products); picked otherwise. */
  | { kind: 'collection_tiles'; id: string; handles: string[] | null; shape: (typeof TILE_SHAPES)[number] }
  | { kind: 'video'; id: string; ratio: (typeof IMAGE_RATIOS)[number]; poster: ThemeImage | null; sample?: true; eager?: true }
  | { kind: 'date'; id: string; at: string }
  | { kind: 'group'; id: string; children: RNode[] }
  | { kind: 'columns'; id: string; phone: 'stack' | 'swipe'; children: RNode[] }

/**
 * A design with the owner's words in it. `shop`: only what may reach a shopper (the owner's own words and photos;
 * the theme's plain defaults; never a sample photo or an example). `preview`: the customizer also shows the theme's
 * samples and examples, marked, so the owner sees what to fill. A fill whose block is gone, or whose kind no longer
 * matches, is ignored on its own (part by part). Heading levels are derived: the design's first heading is h2, the
 * rest h3 (heroes keep the page's h1). `lead`: this design opens the page, so what it shows first loads eagerly: ≤ 2
 * images in all (its photo ≤ 1, a featured cover, a poster, a grid's first cards; architecture 3, speed HIGH 1).
 */
export function resolveDesign(d: Design, fill: Record<string, Fill>, mode: 'shop' | 'preview', lead = false): RNode[] {
  const preview = mode === 'preview'
  const leaf = (b: LeafBlock): RNode | null => {
    const f = fillFor(fill, b)
    const example = b.fill?.example === true
    switch (b.kind) {
      case 'heading': {
        // The owner's own heading, or none if they cleared a plain one (an example cleared is still an example).
        if (f?.kind === 'heading' && !f.text.trim() && !example) return null
        const mine = f?.kind === 'heading' && f.text.trim() ? f.text : null
        if (mine) return { kind: 'heading', id: b.id, size: b.size, text: mine, level: 3 }
        if (!b.text.trim() || (example && !preview)) return null
        return { kind: 'heading', id: b.id, size: b.size, text: b.text, level: 3, ...(example ? { example: true as const } : {}) }
      }
      case 'text': {
        const mine = f?.kind === 'text' && f.body.length ? f.body : null
        if (mine) return { kind: 'text', id: b.id, body: mine }
        if (!b.body.length || (example && !preview)) return null
        return { kind: 'text', id: b.id, body: b.body, ...(example ? { example: true as const } : {}) }
      }
      case 'image': {
        const mine = f?.kind === 'image' ? f.image : null
        if (mine) return { kind: 'image', id: b.id, ratio: b.ratio, image: mine }
        return preview && b.image ? { kind: 'image', id: b.id, ratio: b.ratio, image: b.image, sample: true } : null
      }
      case 'button': {
        if (f?.kind === 'button' && !f.label.trim()) return null
        const mine = f?.kind === 'button' ? f : null
        return { kind: 'button', id: b.id, label: mine ? mine.label : b.label, link: mine ? mine.link : b.link }
      }
      case 'accordion': {
        const items = accordionItems(b, f).flatMap((i, n): { q: string; a: string; example?: true }[] => {
          if (!i.q.trim()) return []
          if (i.a.trim()) return [{ q: i.q, a: i.a }]
          const ex = b.items[n]?.a
          return example && preview && ex ? [{ q: i.q, a: ex, example: true }] : []
        })
        return items.length ? { kind: 'accordion', id: b.id, items } : null
      }
      case 'product_grid': return { kind: 'product_grid', id: b.id, source: f?.kind === 'product_grid' ? f.source : b.source }
      case 'featured_product': {
        const h = f?.kind === 'featured_product' ? f.handle : null
        return h || preview ? { kind: 'featured_product', id: b.id, handle: h } : null
      }
      case 'collection_tiles': {
        const mode = f?.kind === 'collection_tiles' ? f.mode : b.mode
        if (mode === 'auto') return { kind: 'collection_tiles', id: b.id, handles: null, shape: b.shape }
        const hs = f?.kind === 'collection_tiles' ? f.handles : []
        // Picked, none yet: the preview shows the shop's own (auto) so the owner sees the block; the shop shows nothing.
        return hs.length ? { kind: 'collection_tiles', id: b.id, handles: hs, shape: b.shape } : preview ? { kind: 'collection_tiles', id: b.id, handles: null, shape: b.shape } : null
      }
      case 'video': {
        const mine = f?.kind === 'video' ? f.poster : null
        if (mine) return { kind: 'video', id: b.id, ratio: b.ratio, poster: mine }
        return preview && b.poster ? { kind: 'video', id: b.id, ratio: b.ratio, poster: b.poster, sample: true } : { kind: 'video', id: b.id, ratio: b.ratio, poster: null }
      }
      case 'date': { const at = f?.kind === 'date' ? f.at : null; return at ? { kind: 'date', id: b.id, at } : null }
      default: return b satisfies never
    }
  }
  const node = (b: Block): RNode | null => {
    if (b.kind === 'group') { const c = b.children.flatMap((x) => leaf(x) ?? []); return c.length ? { kind: 'group', id: b.id, children: c } : null }
    if (b.kind === 'columns') { const c = b.children.flatMap((x) => node(x) ?? []); return c.length ? { kind: 'columns', id: b.id, phone: b.phone, children: c } : null }
    return leaf(b)
  }
  const out = d.children.flatMap((b) => node(b) ?? [])
  // Derived, never stored: the first heading is h2; eager images only where this design opens the page (≤ 2 in all,
  // its own photos ≤ 1 as in TS0b).
  let first = true, budget = lead ? 2 : 0, photo = lead
  const visit = (ns: RNode[]) => { for (const n of ns) {
    if (n.kind === 'heading') { if (first) { n.level = 2; first = false } }
    else if (n.kind === 'image' && photo && budget) { n.eager = true; photo = false; budget-- }
    else if ((n.kind === 'featured_product' || (n.kind === 'video' && n.poster)) && budget) { n.eager = true; budget-- }
    else if (n.kind === 'product_grid' && budget) { n.eager = Math.min(budget, GRID_PIECES); budget -= n.eager }
    else if (n.kind === 'group' || n.kind === 'columns') visit(n.children)
  } }
  visit(out)
  return out
}

// --- Saving: the owner's words kept only where the theme has a block of their kind ---------------------------------

/** The section with every fill that names no fillable block of its own kind dropped (the save prunes; resolve ignores). */
export function pruneFill(d: Design, s: DesignSection): DesignSection {
  const keep = new Map(fillableOf(d).map((b) => [b.id, b.kind]))
  const fill = Object.fromEntries(Object.entries(s.fill).filter(([k, f]) => keep.get(k) === f.kind))
  return { ...s, fill }
}

/** A design's photos as the page's limit counts them: its photos and its video's poster. */
export const photosOf = (d: Design) => blocksOf(d).filter((b) => b.kind === 'image' || b.kind === 'video').length

// --- Checking a theme's designs (themeCheck) -----------------------------------------------------------------------

/** What is wrong with a theme's designs, in words (empty: nothing). `previous`: the version before, for "a minor
 *  only adds" (no design or block id removed or re-kinded). */
export function designsCheck(designs: readonly Design[], previous?: readonly Design[]): string[] {
  const out: string[] = []
  if (designs.length > MAX_DESIGNS) out.push(`${designs.length} designs; at most ${MAX_DESIGNS}`)
  if (new Set(designs.map((d) => d.id)).size !== designs.length) out.push('Two designs share an id')
  for (const d of designs) {
    const all = blocksOf(d)
    // Any mix of designs on a page stays within the page's limits (impact review: a minor that grew a design could
    // otherwise refuse every save of a look already at the limit): each design × the most a page holds.
    const n = MAX_DESIGNS_PER_PAGE, photos = photosOf(d)
    if (all.length * n > PAGE_LIMITS.blocks) out.push(`Design ${d.id}: ${all.length} blocks; at most ${Math.floor(PAGE_LIMITS.blocks / n)} (${n} can share a page)`)
    if (photos * n > PAGE_LIMITS.photos) out.push(`Design ${d.id}: ${photos} photos; at most ${Math.floor(PAGE_LIMITS.photos / n)} (${n} can share a page)`)
    if (all.length > MAX_DESIGN_BLOCKS) out.push(`Design ${d.id}: ${all.length} blocks; at most ${MAX_DESIGN_BLOCKS}`)
    if (new Set(all.map((b) => b.id)).size !== all.length) out.push(`Design ${d.id}: two blocks share an id`)
    if (!BLOCK_ID.test(d.id)) out.push(`Design ${d.id}: its id isn't a-z, 0-9 and -`)
    for (const b of all) {
      if (b.kind === 'image' && b.image && !b.image.decorative && !b.image.alt.trim()) out.push(`Design ${d.id}: photo ${b.id} has no description`)
      if (b.kind !== 'heading' && b.kind !== 'text' && b.kind !== 'accordion' && 'fill' in b && b.fill?.example) out.push(`Design ${d.id}: ${b.id} can't be an example (only headings, words and answers are)`)
      // TS1b (architecture 10): what only the owner can choose is theirs to fill; a grid's default isn't a collection
      // (the theme can't know the shop's collections).
      if ((b.kind === 'featured_product' || b.kind === 'date' || b.kind === 'video' || (b.kind === 'collection_tiles' && b.mode === 'picked')) && !b.fill) out.push(`Design ${d.id}: ${b.id} must be filled by the owner`)
      if (b.kind === 'product_grid' && b.source.kind === 'collection') out.push(`Design ${d.id}: ${b.id} can't default to a collection`)
      if (b.kind === 'video' && b.poster && !b.poster.decorative && !b.poster.alt.trim()) out.push(`Design ${d.id}: poster ${b.id} has no description`)
    }
    if (all.filter((b) => b.kind === 'video').length > 1) out.push(`Design ${d.id}: at most one video`)
  }
  if (previous) {
    const now = new Map(designs.map((d) => [d.id, new Map(blocksOf(d).map((b) => [b.id, b.kind]))]))
    const fillMarked = new Set(designs.flatMap((d) => fillableOf(d).map((b) => `${d.id}/${b.id}`)))
    for (const p of previous) {
      const n = now.get(p.id)
      if (!n) { out.push(`Design ${p.id} was removed; a minor version only adds`); continue }
      // A design already on shops can't start drawing cards or playing a loop in a minor (it would grow every page
      // holding it past the limits its owner saved under).
      const had = new Set(blocksOf(p).map((b) => b.id))
      for (const [id, k] of n) if (!had.has(id) && (COMMERCE_KINDS.includes(k) || k === 'video')) out.push(`Design ${p.id}: block ${id} adds ${k}; a minor can't add pieces, collections or a video to a design`)
      for (const b of blocksOf(p)) {
        const k = n.get(b.id)
        if (!k) out.push(`Design ${p.id}: block ${b.id} was removed; a minor version only adds`)
        else if (k !== b.kind) out.push(`Design ${p.id}: block ${b.id} changed from ${b.kind} to ${k}`)
        else if ('fill' in b && b.fill && !fillMarked.has(`${p.id}/${b.id}`)) out.push(`Design ${p.id}: block ${b.id} is no longer filled by the owner; a minor version only adds`)
      }
    }
  }
  return out
}
