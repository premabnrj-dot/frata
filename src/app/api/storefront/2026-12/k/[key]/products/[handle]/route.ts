import { apiRequest } from '@/lib/storefront-api/request'
import { RESOURCES_2026_12, handleParam } from '@/lib/storefront-api/resources'

// Live keys, a cached copy: never reads the request (check:api). Spec § 3; V1 plan § SA1·3.
export const maxDuration = 10
export const revalidate = 3600
export const generateStaticParams = () => []
export const GET = apiRequest({ version: '2026-12', tree: 'live', mode: 'isr', resource: 'product', schema: RESOURCES_2026_12.product.schema, params: handleParam, run: RESOURCES_2026_12.product.run })
