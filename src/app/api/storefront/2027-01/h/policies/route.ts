import { apiRequest } from '@/lib/storefront-api/request'
import { RESOURCES_2027_01 } from '@/lib/storefront-api/resources'

// Build keys, in the Frrata-Key header: never cached, from a server only (G·2). 2027-01's own resource (S5a·6).
export const maxDuration = 10
export const dynamic = 'force-dynamic'
export const GET = apiRequest({ version: '2027-01', tree: 'header', mode: 'dynamic', resource: 'policies', schema: RESOURCES_2027_01.policies.schema, run: RESOURCES_2027_01.policies.run })
