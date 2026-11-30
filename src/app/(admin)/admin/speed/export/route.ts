import { inPeriod, isSurface, pageName, periodOf, periodWindow, timingsCsv } from '@/domains/admin/speed-view'
import { realUsers } from '@/lib/admin/speed'
import { ANY_STAFF, requireStaff } from '@/lib/auth/require-staff'

// One page's click timings on Admin › Speed, as CSV (the side panel's Export timings). Staff only. A GET download: it needs the
// signed-in cookie. Periods and measures only, never a shop or a person. Never cached.
export const maxDuration = 30
export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const staff = await requireStaff(ANY_STAFF)
  if (!staff.ok) return new Response(staff.message, { status: 403 })
  const q = new URL(request.url).searchParams
  const surface = q.get('surface') ?? '', route = q.get('route') ?? ''
  if (!isSurface(surface) || route.length > 200 || !route.startsWith('/')) return new Response('Add a page to the link.', { status: 400 })
  const now = new Date()
  const w = periodWindow(periodOf(q.get('period') ?? undefined), now)
  const users = await realUsers(staff, w.from, w.to, w.hourly)
  if (!users.ok) return new Response('We couldn’t read the timings. Try again.', { status: 503 })
  const csv = timingsCsv(inPeriod(users.routes, w.since), { surface, route, name: pageName(surface, route) })
  return new Response(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="Frrata speed ${pageName(surface, route).replace(/[^\w]+/g, ' ').trim()}.csv"`,
      'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
    },
  })
}
