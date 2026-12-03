import type { SignedInSurface } from './targets'

// =============================================================================
// FILE: src/domains/speed/routes.ts — WHICH PAGE A NUMBER BELONGS TO (plan 2026-11-29-speed SP·0 0·1; security review M5:
// a client string can carry an id, a phone or a search, so the server keeps only a template from this allow-list).
// APP_ROUTES is every Console, Admin and partner page, as its folder names it (route groups dropped); a test holds it
// equal to src/app. A path that matches none is dropped, never stored. Queries and hashes never reach here. Pure.
// =============================================================================

export const APP_ROUTES = [
  '/admin', '/admin/activity', '/admin/apps', '/admin/billing', '/admin/billing/invoice/[id]', '/admin/cashflow', '/admin/costs',
  '/admin/ekcode', '/admin/email', '/admin/infrastructure', '/admin/merchants', '/admin/merchants/[id]', '/admin/merchants/[id]/addresses',
  '/admin/merchants/[id]/apps', '/admin/merchants/[id]/modules', '/admin/merchants/[id]/plan', '/admin/merchants/[id]/support',
  '/admin/merchants/new', '/admin/modules', '/admin/names', '/admin/notices', '/admin/offers', '/admin/offers/[tenantId]', '/admin/partners',
  '/admin/plans', '/admin/plans/[code]', '/admin/rate', '/admin/speed', '/admin/staff', '/admin/storefront-api', '/admin/themes', '/admin/themes/[key]/[version]',
  '/admin/trials',
  '/console', '/console/activity', '/console/analytics', '/console/analytics/[source]', '/console/apps', '/console/apps/[app]',
  '/console/apps/communication', '/console/apps/delivery_zones', '/console/apps/ekcode', '/console/apps/gst', '/console/apps/true_profit',
  '/console/brand', '/console/brand/checkout', '/console/collections', '/console/collections/[handle]', '/console/collections/new',
  '/console/content', '/console/customers', '/console/fixtures/neel', '/console/fixtures/transition', '/console/fixtures/ui', '/console/import', '/console/look',
  '/console/look/customize', '/console/look/history', '/console/notices', '/console/offers', '/console/offers/[id]', '/console/offers/new',
  '/console/orders', '/console/orders/[number]', '/console/orders/print', '/console/preview/[[...path]]', '/console/products',
  '/console/products/[handle]', '/console/products/import', '/console/products/new', '/console/products/photos', '/console/products/tax',
  '/console/search', '/console/settings', '/console/settings/[section]', '/console/settings/billing', '/console/settings/emails',
  '/console/settings/emails/[kind]', '/console/settings/notifications', '/console/settings/online-payments', '/console/settings/people',
  '/console/settings/shipping-costs', '/console/settings/web-address', '/console/settings/website', '/console/setup',
  '/console/studio-preview/[[...path]]', '/console/theme-preview/[revision]/[[...path]]',
  '/partner', '/partner/clients/[link]', '/partner/credits', '/partner/details', '/partner/developer', '/partner/earnings', '/partner/earnings/about',
  '/partner/fixtures/studio',
  '/partner/new', '/partner/notices', '/partner/passkeys', '/partner/sign-in', '/partner/studio', '/partner/team',
] as const

/** A shop page's template, from the visit beacon's own path shape (src/domains/analytics/event.ts pathShape). */
export const SHOP_ROUTES = ['/', '/products', '/products/[handle]', '/products/page/[n]', '/collections', '/collections/[handle]', '/bag', '/checkout', '/orders', '/policies/[page]', '/pages/[handle]', 'other'] as const

export const MAX_ROUTE = 120
const SEGMENT = /^[^/\s]{1,200}$/

type Compiled = { template: string; parts: string[]; statics: number; rest: boolean }
const compile = (template: string): Compiled => {
  const parts = template.split('/').slice(1)
  return { template, parts, statics: parts.filter((p) => !p.startsWith('[')).length, rest: parts.some((p) => p.startsWith('[[...') || p.startsWith('[...')) }
}
// Most specific first: more static segments win (`/console/products/new` before `/console/products/[handle]`), and a
// catch-all comes last among equals.
const COMPILED = APP_ROUTES.map(compile).sort((a, b) => b.statics - a.statics || Number(a.rest) - Number(b.rest) || b.parts.length - a.parts.length)

function matches(c: Compiled, segs: string[]): boolean {
  for (let i = 0; i < c.parts.length; i++) {
    const p = c.parts[i]!
    if (p.startsWith('[[...')) return segs.slice(i).every((s) => SEGMENT.test(s))
    if (p.startsWith('[...')) return segs.length > i && segs.slice(i).every((s) => SEGMENT.test(s))
    const s = segs[i]
    if (s === undefined) return false
    if (p.startsWith('[')) { if (!SEGMENT.test(s)) return false } else if (p !== s) return false
  }
  return segs.length === c.parts.length
}

/** The surface a signed-in path belongs to, by its first segment. */
export function surfaceOfPath(path: string): SignedInSurface | null {
  const first = path.split('/')[1]
  return first === 'console' ? 'console' : first === 'admin' ? 'admin' : first === 'partner' ? 'partner' : null
}

/** A signed-in page's template, or null when the path is no page of ours (dropped). The path only: never a query. */
export function routeOf(path: string): { surface: SignedInSurface; route: string } | null {
  if (typeof path !== 'string' || path.length > 2000 || !path.startsWith('/') || /[?#]/.test(path)) return null
  const clean = path.length > 1 ? path.replace(/\/+$/, '') : path
  const surface = surfaceOfPath(clean)
  if (!surface) return null
  const segs = clean.split('/').slice(1)
  const hit = COMPILED.find((c) => matches(c, segs))
  return hit ? { surface, route: hit.template } : null
}

/** A shop path shape (pathShape's answer) as its template: a handle never becomes a route of its own. */
export function shopRouteOf(shape: string | undefined): (typeof SHOP_ROUTES)[number] {
  if (!shape) return 'other'
  if ((SHOP_ROUTES as readonly string[]).includes(shape)) return shape as (typeof SHOP_ROUTES)[number]
  if (shape === '/products/page') return '/products/page/[n]'
  const [, a] = shape.split('/')
  if (a === 'products') return '/products/[handle]'
  if (a === 'collections') return '/collections/[handle]'
  if (a === 'policies') return '/policies/[page]'
  if (a === 'pages') return '/pages/[handle]'
  return 'other'
}
