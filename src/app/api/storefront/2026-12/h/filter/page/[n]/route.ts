import { apiRequest } from '@/lib/storefront-api/request'
import { RESOURCES_2026_12, filterParam } from '@/lib/storefront-api/resources'

// Test keys: a filtered list, never cached (SA1b D·5).
export const maxDuration = 10
export const dynamic = 'force-dynamic'
export const GET = apiRequest({ version: '2026-12', tree: 'header', mode: 'dynamic', resource: 'filter', schema: RESOURCES_2026_12.filter.schema, params: filterParam, limit: 'search', run: RESOURCES_2026_12.filter.run })
