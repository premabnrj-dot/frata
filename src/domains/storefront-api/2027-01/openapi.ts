// =============================================================================
// FILE: src/domains/storefront-api/2027-01/openapi.ts
//
// THE PUBLISHED DESCRIPTION OF VERSION 2027-01 (S5a·5): 2026-12's paths, from the same closed schemas (2027-01's
// re-export 2026-12's), under 2027-01's name and server, with what 2027-01 adds. Served at
// api.frrata.shop/2027-01/openapi.json once released (S5a·14); until then the edge refuses the path on production.
// =============================================================================

import { describeVersion, keyPaths } from '../2026-12/openapi'

export function openApi() {
  return describeVersion('2027-01', keyPaths())
}
