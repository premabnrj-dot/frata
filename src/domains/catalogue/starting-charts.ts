// The starting size charts a shop gets, from what it said it sells (all of the common ones if it skipped): the category
// packs' chart keys, as charts. Its own file, so neither the packs nor size-charts.ts (both read by client components)
// carries the other: only the server's ensureTypes (src/lib/catalogue/handles.ts) reads this.
import { chartKeys } from './packs'
import { PRESETS, type Preset } from './size-charts'

export const presetsFor = (sells: readonly string[]): Preset[] => chartKeys(sells).map((k) => PRESETS[k])

/**
 * Settings › Store details' warn line (C1b·4): for each key, how many of the store's products have a type named as one of
 * that pack's own starting charts (`typeUse`: products by type name). One size is every store's, so it never counts.
 */
export function chartUse(keys: readonly string[], typeUse: Readonly<Record<string, number>>): Record<string, number> {
  return Object.fromEntries(keys.map((k) => [k, presetsFor([k]).filter((p) => p.name !== PRESETS.one_size.name).reduce((n, p) => n + (typeUse[p.name] ?? 0), 0)]))
}
