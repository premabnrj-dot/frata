import type { IconName } from '../icons/names'

// =============================================================================
// FILE: src/domains/content/menus-facts.ts — a store's menus: their shape, limits and soft warnings (S7a·5, moved
// unchanged from themes/site-facts.ts; a menu is the store's content since V1). No zod: a browser half (Console ›
// Content's menus read it). The schema is menus.ts beside it; themes/site-facts.ts re-exports both for theme code.
// =============================================================================

export type MenuItem = { id: string; label: string; link: string; icon: IconName | null; children: MenuItem[] }
export type Menus = { main: MenuItem[] | null; footer: MenuItem[] | null; tabs: MenuItem[] | null }
/** Limits (Baymard 2026: subdivide past ~10; Shopify: 3 levels). */
export const MENU_LIMITS = { depth: 3, items: 12, tabs: 5, label: 40 } as const
/** The menus a shop shows: what the merchant made, else the ones made from its collections (as before menus). */
export function menusOf(set: Partial<Menus> | undefined, collections: { handle: string; title: string }[]): Menus {
  const fromCollections: MenuItem[] = [{ id: 'shop-all', label: 'Shop all', link: '/products', icon: null, children: [] },
    ...collections.slice(0, 5).map((c) => ({ id: `c-${c.handle}`.slice(0, 40), label: c.title.slice(0, MENU_LIMITS.label), link: `/collections/${c.handle}`, icon: null, children: [] }))]
  return { main: set?.main ?? fromCollections, footer: set?.footer ?? null, tabs: set?.tabs ?? null }
}
/** Soft warnings while editing (never refusals): long menus overwhelm shoppers (Baymard 2026). */
export function menuWarnings(xs: MenuItem[]): string[] {
  const out: string[] = []
  if (xs.length > 7) out.push('More than 7 top items: shoppers find fewer faster.')
  for (const x of xs) if (x.children.length > 10) out.push(`${x.label} has more than 10 items: split it.`)
  return out
}
