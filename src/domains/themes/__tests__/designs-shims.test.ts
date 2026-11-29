import { describe, expect, it } from 'vitest'
import * as blocks from '../blocks'
import * as cleanImages from '../clean-images'
import * as designTree from '../design-tree'
import * as sections from '../sections'
import * as sectionsFacts from '../sections-facts'
import * as designs from '../../designs/designs'
import * as cleanFill from '../../designs/clean-fill'
import * as designTreeHome from '../../designs/design-tree'
import * as fill from '../../designs/fill'
import * as fillFacts from '../../designs/fill-facts'

// S7a·7: theme code re-exports what moved to src/domains/designs; each name is the very same object, never a copy.
describe('the theme shims re-export the designs modules', () => {
  it('blocks.ts: DesignSchema, resolveDesign, pruneFill, designsCheck', () => {
    for (const n of ['DesignSchema', 'resolveDesign', 'pruneFill', 'designsCheck', 'COMMERCE_KINDS', 'PAGE_LIMITS'] as const) {
      expect(blocks[n]).toBe(designs[n])
    }
  })
  it('sections.ts: FillSchema, DesignSectionSchema, ImageSchema, blockId, fillText', () => {
    for (const n of ['FillSchema', 'DesignSectionSchema', 'ImageSchema', 'SourceSchema', 'blockId', 'fillText', 'productHandle', 'collectionHandle'] as const) {
      expect(sections[n]).toBe(fill[n])
    }
  })
  it('sections-facts.ts: the facts', () => {
    for (const n of ['BLOCK_ID', 'GRID_PIECES', 'MAX_TILES', 'ALL_SECTION_SCHEMES'] as const) {
      expect(sectionsFacts[n]).toBe(fillFacts[n])
    }
  })
  it('clean-images.ts: cleanFill', () => {
    expect(cleanImages.cleanFill).toBe(cleanFill.cleanFill)
  })
  it('design-tree.ts: every export', () => {
    const shim = designTree as Record<string, unknown>, home = designTreeHome as Record<string, unknown>
    expect(Object.keys(shim).sort()).toEqual(Object.keys(home).sort())
    for (const k of Object.keys(home)) expect(shim[k]).toBe(home[k])
  })
})
