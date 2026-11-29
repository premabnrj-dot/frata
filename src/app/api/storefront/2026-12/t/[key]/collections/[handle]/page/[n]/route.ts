import { apiRequest } from '@/lib/storefront-api/request'
import { RESOURCES_2026_12, handlePageParam } from '@/lib/storefront-api/resources'

// Test keys: drafts, never cached. Spec § 3; V1 plan § SA1·3.
export const maxDuration = 10
export const dynamic = 'force-dynamic'
export const GET = apiRequest({ version: '2026-12', tree: 'test', mode: 'dynamic', resource: 'collection', schema: RESOURCES_2026_12.collection.schema, params: handlePageParam, run: RESOURCES_2026_12.collection.run })
