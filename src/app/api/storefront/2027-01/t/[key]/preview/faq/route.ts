import { apiRequest } from '@/lib/storefront-api/request'
import { RESOURCES_2027_01 } from '@/lib/storefront-api/resources'

// The FAQ's draft under a signed preview token (ADR-0018 § 12; SA1b D·4): never cached, read from the Frrata-Preview header.
export const maxDuration = 10
export const dynamic = 'force-dynamic'
export const GET = apiRequest({ version: '2027-01', tree: 'test', mode: 'preview', resource: 'preview_faq', schema: RESOURCES_2027_01.previewFaq.schema, entry: RESOURCES_2027_01.previewFaq.entry, run: RESOURCES_2027_01.previewFaq.run })
