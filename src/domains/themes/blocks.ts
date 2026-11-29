import { blocksOf } from './design-tree'
import { COMMERCE_KINDS, DesignSchema, PAGE_LIMITS, photosOf, pruneFill, type Design, type LeafBlock } from '../designs/designs'
import { MAX_COMMERCE_DESIGNS, MAX_LOOPS, SectionSchema, VIDEO_KEYS, fillText, type Fill, type SectionOf } from './sections'

// =============================================================================
// FILE: src/domains/themes/blocks.ts — THE BLOCK CATALOGUE's save steps (Theme Studio spec § 2; plan docs/plans/2026-11-11-theme-studio-ts0b.md).
// The catalogue itself (DesignSchema, resolveDesign, pruneFill, designsCheck) moved to src/domains/designs/designs.ts
// in S7a·7 (docs/plans/2026-11-29-s7a-theme-shared-parts.md) and is re-exported below, so theme code keeps its
// imports. What stays here parses the section library (SectionSchema): the save's design step, the page's limits and
// the loops a Home plays. Pure: no I/O. It moves with the section library in S4.
// =============================================================================

/** The design catalogue: its one home is designs/designs.ts (S7a·7); theme code keeps these names. */
export { COMMERCE_KINDS, DesignSchema, IMAGE_RATIOS, MAX_DESIGN_BLOCKS, MAX_DESIGNS, PAGE_LIMITS, TILE_SHAPES, designsCheck, pruneFill, resolveDesign, type Block, type BlockKind, type Design, type DesignInput, type LeafBlock, type RNode } from '../designs/designs'

/** The kinds an owner can fill (every leaf). */
export type FillableKind = LeafBlock['kind']

/** A drop date at most this far ahead (the save; words, never a database error). */
export const MAX_DATE_DAYS = 400
/** A manifest's designs, each parsed on its own (one that doesn't parse is left out, never the rest). The one reader:
 *  resolve, the save, themeCheck and the customizer (impact review). */
export const designsOf = (m: { designs?: unknown[] }): Design[] => (m.designs ?? []).flatMap((d) => { const r = DesignSchema.safeParse(d); return r.success ? [r.data] : [] })

// --- Saving: the owner's words kept only where the theme has a block of their kind ---------------------------------

const bytes = (t: string) => new TextEncoder().encode(t).length
/** The owner's words in a fill, as bytes (Devanagari is 3 a character: the 64 kB revision check counts bytes). */
const fillBytes = (f: Fill) => fillText(f).reduce((n, t) => n + bytes(t), 0)

/** A design that draws product cards or collection tiles (≤ MAX_COMMERCE_DESIGNS a page). */
export const isCommerce = (d: Design) => blocksOf(d).some((b) => COMMERCE_KINDS.includes(b.kind))
/** The design's one video block (a design may hold one: themeCheck), or null. Its loop is the section's `video`. */
export const hasOneVideo = (d: Design) => blocksOf(d).filter((b) => b.kind === 'video').length === 1

/** The loops a Home plays: shown sections that may carry one (where the theme lists them) and name a video. */
export function loopsOf(home: readonly unknown[], videoOk: readonly string[]): number {
  return home.filter((raw) => {
    const s = raw as { key?: unknown; hidden?: unknown; video?: { id?: unknown } } | null
    return !!s && typeof s.key === 'string' && (VIDEO_KEYS as readonly string[]).includes(s.key) && videoOk.includes(s.key) && s.hidden !== true && typeof s.video?.id === 'string'
  }).length
}

/** Why the designs on a page can't be saved (empty: they can). `designs` are the look's theme version's. */
export function designProblems(designs: readonly Design[], home: readonly { key: string }[]): string[] {
  const byId = new Map(designs.map((d) => [d.id, d]))
  const out: string[] = []
  let blocks = 0, text = 0, photos = 0, commerce = 0
  for (const raw of home) {
    if (raw.key !== 'design') continue
    const s = raw as SectionOf<'design'>
    const d = byId.get(s.design)
    if (!d) { out.push('That design isn’t in this theme. Remove it, or undo the last change.'); continue }
    if (s.hidden) continue
    blocks += blocksOf(d).length
    text += Object.values(s.fill).reduce((n, f) => n + fillBytes(f), 0)
    photos += photosOf(d)
    if (isCommerce(d)) commerce++
  }
  if (commerce > MAX_COMMERCE_DESIGNS) out.push(`At most ${MAX_COMMERCE_DESIGNS} designs with pieces or collections on a page. Hide or remove one.`)
  if (blocks > PAGE_LIMITS.blocks) out.push(`Designs on this page hold ${blocks} blocks; at most ${PAGE_LIMITS.blocks}. Hide or remove one.`)
  if (text > PAGE_LIMITS.textBytes) out.push('The words in this page’s designs are too long. Shorten them, or remove a design.')
  if (photos > PAGE_LIMITS.photos) out.push(`Designs on this page hold ${photos} photos; at most ${PAGE_LIMITS.photos}. Hide or remove one.`)
  return out
}

/** A design section's loop dropped unless the design has exactly one video block and the theme offers video in
 *  designs (the save and resolveTheme: one rule; architecture blocker 1). A section without `video` is returned as is. */
export function keepDesignVideo(d: Design, s: SectionOf<'design'>, videoOk: readonly string[]): SectionOf<'design'> {
  if (!s.video || (hasOneVideo(d) && videoOk.includes('design'))) return s
  const { video: _drop, ...rest } = s
  return rest
}

export type SaveCtx = {
  now: Date
  /** The theme's allowed.videoSections. */
  videoOk: readonly string[]
  /** Loops in the draft as stored before this save: a look already past MAX_LOOPS keeps them, never grows. */
  loopsBefore: number
}
/** The save's design step (pure, tested): every fill pruned to its block's id and kind first, a design's loop kept
 *  only where it may play, then the page's limits, the loops and the dates. `home` is the layer's sections as sent;
 *  design sections come back parsed and pruned, the rest as they were. */
export function designsForSave(designs: readonly Design[], home: readonly unknown[], ctx: SaveCtx): { error: string } | { home: unknown[] } {
  const byId = new Map(designs.map((d) => [d.id, d]))
  const out = home.map((x) => {
    const r = SectionSchema.safeParse(x)
    if (!r.success || r.data.key !== 'design' || !byId.has(r.data.design)) return x
    const d = byId.get(r.data.design)!
    return keepDesignVideo(d, pruneFill(d, r.data), ctx.videoOk)
  })
  const parsed = out.flatMap((x) => { const r = SectionSchema.safeParse(x); return r.success ? [r.data] : [] })
  const problems = designProblems(designs, parsed)
  if (problems.length) return { error: problems[0]! }
  const loops = loopsOf(out, ctx.videoOk)
  if (loops > MAX_LOOPS && loops > ctx.loopsBefore) return { error: `A Home plays at most ${MAX_LOOPS} videos. Remove one first.` }
  const latest = ctx.now.getTime() + MAX_DATE_DAYS * 86_400_000
  for (const s of parsed) {
    if (s.key !== 'design') continue
    if (Object.values(s.fill).some((f) => f.kind === 'date' && f.at && Number.isNaN(Date.parse(f.at)))) return { error: 'That drop date can’t be read. Pick it again.' }
    if (Object.values(s.fill).some((f) => f.kind === 'date' && f.at && Date.parse(f.at) > latest)) return { error: `A drop date can be at most ${MAX_DATE_DAYS} days away. Pick a nearer one.` }
  }
  return { home: out }
}

export { blocksOf, fillableOf, thumbOf } from './design-tree'
export { MAX_COMMERCE_DESIGNS, MAX_LOOPS }
