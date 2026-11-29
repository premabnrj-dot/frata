import { apiRequest } from '@/lib/storefront-api/request'
import { RESOURCES_2027_01 } from '@/lib/storefront-api/resources'

// Live keys, a cached copy: never reads the request (check:api). 2027-01's own resource (S5a·6).
export const maxDuration = 10
export const revalidate = 3600
export const generateStaticParams = () => []
export const GET = apiRequest({ version: '2027-01', tree: 'live', mode: 'isr', resource: 'policies', schema: RESOURCES_2027_01.policies.schema, run: RESOURCES_2027_01.policies.run })
