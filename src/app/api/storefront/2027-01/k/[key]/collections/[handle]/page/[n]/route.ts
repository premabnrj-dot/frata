import { apiRequest } from '@/lib/storefront-api/request'
import { RESOURCES_2027_01, handlePageParam } from '@/lib/storefront-api/resources'

// Live keys, a cached copy: never reads the request (check:api). Spec § 3; V1 plan § SA1·3.
export const maxDuration = 10
export const revalidate = 3600
export const generateStaticParams = () => []
export const GET = apiRequest({ version: '2027-01', tree: 'live', mode: 'isr', resource: 'collection', schema: RESOURCES_2027_01.collection.schema, params: handlePageParam, run: RESOURCES_2027_01.collection.run })
