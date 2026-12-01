import { listQuery } from '@/domains/catalogue/list-query'
import { holds } from '@/domains/tenancy/roles'
import { ANY_MEMBER, requireMember } from '@/lib/auth/require-member'
import { errName } from '@/lib/log'
import { listProducts, PRODUCTS_PAGE } from '@/lib/queries/catalogue'
import { row } from '../_components/rows'

// =============================================================================
// FILE: src/app/(console)/console/products/rows/route.ts — THE PRODUCTS LIST AS YOU TYPE (speed plan 1·10; F22).
// GET with the page's own query (?status=&sort=&q=&page=): the rows the page would render, built by the same `row()`,
// from the same `listProducts` (one transaction). No render of the page per pause, as Orders' rows route. The tenant is
// the member's own, never a parameter. A member whose role holds catalogue.read only; a partner's Builder is not a
// member here and gets the refusal, so its list keeps asking the page. Never cached. Logs never carry `q`.
// =============================================================================

export const dynamic = 'force-dynamic'
export const maxDuration = 10

const json = (status: number, body: unknown) => Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } })

export async function GET(request: Request) {
  const auth = await requireMember(ANY_MEMBER)
  if (!auth.ok || !holds(auth.membership.role, 'catalogue.read')) return json(403, { error: auth.ok ? 'You do not have access to this store' : auth.message })
  const query = listQuery(Object.fromEntries(new URL(request.url).searchParams))
  const now = new Date()
  try {
    const list = await listProducts(auth.membership.tenantId, query)
    return json(200, { rows: list.rows.map((r) => row(r, now)), total: list.total, more: query.page * PRODUCTS_PAGE < list.total })
  } catch (err) {
    console.error('[products/rows]', errName(err))
    return json(500, { error: 'We couldn’t search just now. Press Enter to try again.' })
  }
}
