// =============================================================================
// FILE: src/domains/brand/pairings.ts — the curated display faces a shop may wear (S7a·4: out of themes/types.ts).
// The brand record's fonts are these plus the two Devanagari faces (record.ts); theme code re-exports them until S7b.
// =============================================================================

/** Curated display faces; body is always Inter. Bricolage is Frrata's own face and never ships to a shop (brand rule 35). */
export const PAIRINGS = ['fraunces', 'cormorant', 'inter', 'playfair', 'dmserif', 'schibsted'] as const
export type Pairing = (typeof PAIRINGS)[number]
export const PAIRING_NAMES: Record<Pairing, string> = { fraunces: 'Fraunces', cormorant: 'Cormorant', inter: 'Inter', playfair: 'Playfair Display', dmserif: 'DM Serif Display', schibsted: 'Schibsted Grotesk' }
