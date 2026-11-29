import { acceptedBase } from '@/domains/media/sizes'
import type { Fill } from './fill'

// =============================================================================
// FILE: src/domains/designs/clean-fill.ts — a design's photos rebuilt for this shop, or refused (security review M3).
// Cut out of themes/clean-images.ts in S7a·7 (docs/plans/2026-11-29-s7a-theme-shared-parts.md): Content's pages and
// the look's designs keep one photo rule; themes/clean-images.ts re-exports it and calls it for a design section.
// =============================================================================

/** A design's or a page's fill with every photo rebuilt for this shop (null: one came from elsewhere). Exhaustive by
 *  kind (security review M3: one rule for the look's designs and the shop's pages). A page's FAQ holds no photo. */
export function cleanFill<F extends { kind: string }>(fill: Record<string, F>, tenantId: string, host: string | null): Record<string, F> | null {
  try {
    return Object.fromEntries(Object.entries(fill).map(([k, raw]): [string, F] => {
      const f = raw as unknown as Fill | { kind: 'faq' }
      const own = <I extends { base: string }>(img: I): I => {
        const base = host ? acceptedBase(img.base, host, tenantId, 'theme') ?? acceptedBase(img.base, host, tenantId, 'products') : null
        if (!base) throw new Error('image')
        return { ...img, base }
      }
      switch (f.kind) {
        case 'image': return f.image ? [k, { ...f, image: own(f.image) } as unknown as F] : [k, raw]
        // TS1b: a video block's poster is a photo like any other (security MED-2).
        case 'video': return f.poster ? [k, { ...f, poster: own(f.poster) } as unknown as F] : [k, raw]
        case 'heading': case 'text': case 'button': case 'accordion': case 'faq':
        case 'product_grid': case 'featured_product': case 'collection_tiles': case 'date': return [k, raw]
        default: return f satisfies never
      }
    }))
  } catch { return null }
}

