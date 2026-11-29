import { openApi } from '@/domains/storefront-api/2026-12/openapi'
import { describeVersion } from '@/lib/storefront-api/released'

// The published description of version 2026-12: no key, no shop data (check:tenant § 9's one entry point). Spec § 8.
// On production, the one 404 until the version is released (released.ts: the second lock, S5a·6b).
export const maxDuration = 10
export const revalidate = 3600
export const GET = () => describeVersion('2026-12', () => openApi())
