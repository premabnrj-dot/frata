import { describe, expect, it } from 'vitest'
import { cleanFill } from '../clean-fill'
import { FillSchema } from '../fill'

// A design's fill and its photo rule (Theme Studio TS1a, TS1b). Moved unchanged from themes/__tests__/blocks.test.ts
// and commerce-blocks.test.ts with FillSchema and cleanFill (S7a·7, docs/plans/2026-11-29-s7a-theme-shared-parts.md);
// the cases that need a theme's designs stay there.
const T = '11111111-1111-4111-8111-111111111111', OTHER = '22222222-2222-4222-8222-222222222222'
const HOST = 'abc.public.blob.vercel-storage.com'
const photo = (t = T) => ({ base: `https://${HOST}/tenants/${t}/theme/a1b2c3d4-0000-4000-8000-000000000001`, widths: [400], width: 4, height: 5, alt: 'A loafer', decorative: false, focus: null })

describe('TS1a: cleanFill', () => {
  it('a page\'s photos are this shop\'s own; its FAQ passes through', () => {
    const faq = { kind: 'faq', items: [{ q: 'x', a: 'y' }] }
    expect(cleanFill({ photo: { kind: 'image', image: photo() }, questions: faq } as never, T, HOST)).not.toBeNull()
    expect(cleanFill({ photo: { kind: 'image', image: photo(OTHER) } } as never, T, HOST)).toBeNull()
    expect(cleanFill({ photo: { kind: 'image', image: { ...photo(), base: 'https://evil.example/x' } } } as never, T, HOST)).toBeNull()
    const productPhoto = { ...photo(), base: photo().base.replace('/theme/', '/products/') }
    expect(cleanFill({ photo: { kind: 'image', image: productPhoto } } as never, T, HOST)).not.toBeNull()
  })
})

describe('TS1b: the fill', () => {
  it('a product grid shows the board\'s 4: no count to send', () => {
    expect(FillSchema.safeParse({ kind: 'product_grid', source: { kind: 'newest' }, count: 24 }).data).toEqual({ kind: 'product_grid', source: { kind: 'newest' } })
    expect(FillSchema.safeParse({ kind: 'collection_tiles', mode: 'picked', handles: ['a', 'b', 'c', 'd', 'e'] }).success).toBe(false)
    expect(FillSchema.safeParse({ kind: 'collection_tiles', mode: 'picked', handles: ['a', 'a'] }).success).toBe(false)
  })
  it('a poster is a photo: from another shop, the save is refused', () => {
    expect(cleanFill({ video: { kind: 'video', poster: photo(OTHER) } }, T, HOST)).toBeNull()
    expect(cleanFill({ video: { kind: 'video', poster: photo() } }, T, HOST)).not.toBeNull()
  })
})
