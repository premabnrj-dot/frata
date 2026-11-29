import { apiRequest } from '@/lib/storefront-api/request'
import { RESOURCES_2026_12, searchParam } from '@/lib/storefront-api/resources'

// Build keys, in the Frrata-Key header: drafts, never cached, from a server only (G·2; ADR-0018's build-key amendment).
export const maxDuration = 10
export const dynamic = 'force-dynamic'
export const GET = apiRequest({ version: '2026-12', tree: 'header', mode: 'dynamic', resource: 'search', schema: RESOURCES_2026_12.search.schema, params: searchParam, limit: 'search', run: RESOURCES_2026_12.search.run })
