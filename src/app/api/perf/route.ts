import { ANY_MEMBER, requireMember } from '@/lib/auth/require-member'
import { requirePartner } from '@/lib/auth/require-partner'
import { ANY_STAFF, requireStaff } from '@/lib/auth/require-staff'
import { NO_SHOP } from '@/domains/speed/report'
import { ingestReport, type Identify } from '@/lib/perf/ingest'

// The signed-in speed reporter's ingest (plan 2026-11-29-speed SP·0 0·2; src/lib/perf/ingest.ts has every rule). Who is
// asking is decided HERE, by the server's own checks, per surface the report touches: Console rows take the store
// requireMember resolved (the frata_tenant cookie only selects among what app_access_for_v2 returned), Admin's and the
// partner workspace's take no shop. A Builder's Console report is dropped (requireMember refuses a Builder).
const identify: Identify = async (surface) => {
  if (surface === 'console') {
    const m = await requireMember(ANY_MEMBER)
    return m.ok ? { tenantId: m.membership.tenantId, userId: m.userId } : null
  }
  if (surface === 'admin') {
    const s = await requireStaff(ANY_STAFF)
    return s.ok === true ? { tenantId: NO_SHOP, userId: s.userId } : null
  }
  const p = await requirePartner()
  return p.ok ? { tenantId: NO_SHOP, userId: p.userId } : null
}

export const maxDuration = 10

export async function POST(request: Request) {
  return ingestReport(request, identify)
}
