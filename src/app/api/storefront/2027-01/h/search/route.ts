import { apiRequest } from '@/lib/storefront-api/request'
import { RESOURCES_2027_01, searchParam } from '@/lib/storefront-api/resources'

// Build keys, in the Frrata-Key header: drafts, never cached, from a server only (G·2; ADR-0018's build-key amendment).
export const maxDuration = 10
export const dynamic = 'force-dynamic'
export const GET = apiRequest({ version: '2027-01', tree: 'header', mode: 'dynamic', resource: 'search', schema: RESOURCES_2027_01.search.schema, params: searchParam, limit: 'search', run: RESOURCES_2027_01.search.run })
