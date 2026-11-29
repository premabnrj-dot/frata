// =============================================================================
// FILE: src/components/designs/form-ctx.ts — what a design's form is given (S7a·11,
// docs/plans/2026-11-29-s7a-theme-shared-parts.md: out of the customizer's section-form.tsx, which re-exports it, so
// Console › Content types its form without importing theme code). A type only: no directive, nothing a browser runs.
// =============================================================================

import type { Design } from '@/domains/designs/designs'
import type { ProductLayout, PROMISES, SectionScheme, VideoKey } from '@/domains/designs/fill-facts'
import type { LibraryPhoto, LinkTarget } from './controls'

export type FormCtx = {
  tenantId: string
  targets: LinkTarget[]
  collections: { handle: string; title: string }[]
  schemes: { key: SectionScheme; name: string }[]
  masks: ('none' | 'arch')[]
  /** The products section's layouts this theme offers (Signal plan T1). */
  layouts: readonly ProductLayout[]
  /** Whether this theme shows section labels (theme Signal): then each section asks for its label. */
  labels: boolean
  promiseWords: Record<(typeof PROMISES)[number], { text: string; true: boolean }>
  /** The shop's product photos (each product's first, newest first): "From your products" in a photo field (Look v3). */
  photos: LibraryPhoto[]; shopName: string
  /** The shop's products, newest first (Shop the look picks from them). */
  products: { handle: string; title: string }[]
  /** V1: the sections this theme lets carry a loop, and whether video is switched on for shops (Mux is set up). */
  video?: { sections: readonly VideoKey[]; on: boolean }
  /** TS1b: the Home already plays MAX_LOOPS (a section without a loop offers none). */
  loopsFull?: boolean
  /** Signal 1.2 (S2): Image with text's Spotlight layout and the Hero's script line, where the theme offers them. */
  spotlight?: boolean; heroScript?: boolean
  /** TS0b: this theme version's designs, by id (a design's form and readiness read them). */
  designs?: Record<string, Design>
}
