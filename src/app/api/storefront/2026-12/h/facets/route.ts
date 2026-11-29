import { apiRequest } from '@/lib/storefront-api/request'
import { RESOURCES_2026_12 } from '@/lib/storefront-api/resources'

// Test keys: the filter menu, never cached (SA1b D·5).
export const maxDuration = 10
export const dynamic = 'force-dynamic'
export const GET = apiRequest({ version: '2026-12', tree: 'header', mode: 'dynamic', resource: 'facets', schema: RESOURCES_2026_12.facets.schema, run: RESOURCES_2026_12.facets.run })
