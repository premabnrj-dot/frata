import { z } from 'zod'
import { ICON_NAMES } from '../icons/names'
import { shopPath } from './path-schema'
import { MENU_LIMITS, type MenuItem } from './menus-facts'

// =============================================================================
// FILE: src/domains/content/menus.ts — MenusSchema, the tolerant shape a stored menu is read through (S7a·5, moved
// unchanged from themes/site.ts). Links are shopPath (D0): a link inside the shop only, never a copy of the rule.
// =============================================================================

export * from './menus-facts'

const item: z.ZodType<MenuItem> = z.lazy(() => z.object({
  id: z.string().regex(/^[a-z0-9-]{1,40}$/), label: z.string().trim().min(1).max(MENU_LIMITS.label), link: shopPath,
  icon: z.enum(ICON_NAMES).nullable().default(null), children: z.array(item).max(MENU_LIMITS.items).default([]),
}) as z.ZodType<MenuItem>)
const depthOk = (xs: MenuItem[], d = 1): boolean => xs.every((x) => (x.children.length ? d < MENU_LIMITS.depth && depthOk(x.children, d + 1) : true))
export const MenusSchema = z.object({
  main: z.array(item).max(MENU_LIMITS.items).refine((xs) => depthOk(xs), 'At most 3 levels').nullable(),
  footer: z.array(item).max(MENU_LIMITS.items).refine((xs) => xs.every((x) => !x.children.length), 'One level').nullable(),
  tabs: z.array(item).max(MENU_LIMITS.tabs).refine((xs) => xs.every((x) => !x.children.length && x.icon), 'Each tab needs an icon and no sub-items').nullable(),
}).partial()
