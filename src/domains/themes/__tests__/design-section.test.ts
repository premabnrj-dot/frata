import { describe, expectTypeOf, it } from 'vitest'
import type { DesignSection } from '@/domains/designs/fill'
import type { SectionOf } from '../sections'

// S7a·7 (docs/plans/2026-11-29-s7a-theme-shared-parts.md): the design section's schema moved to src/domains/designs,
// and the section library's union imports it back. The type the page engine reads and the one the library reads are
// one type, never two that drift (npm run typecheck holds it).
describe('the design section', () => {
  it('SectionOf<\'design\'> is DesignSection', () => {
    expectTypeOf<SectionOf<'design'>>().toEqualTypeOf<DesignSection>()
  })
})
