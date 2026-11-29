import { apiRequest } from '@/lib/storefront-api/request'
import { RESOURCES_2026_12 } from '@/lib/storefront-api/resources'

// Test keys: drafts, never cached. Spec § 3; V1 plan § SA1·3.
export const maxDuration = 10
export const dynamic = 'force-dynamic'
export const GET = apiRequest({ version: '2026-12', tree: 'test', mode: 'dynamic', resource: 'collections', schema: RESOURCES_2026_12.collections.schema, run: RESOURCES_2026_12.collections.run })
