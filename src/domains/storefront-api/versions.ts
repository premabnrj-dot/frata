// =============================================================================
// FILE: src/domains/storefront-api/versions.ts
//
// THE STOREFRONT API'S VERSIONS (spec docs/specs/2026-11-11-storefront-api.md § 7): one list, newest last. A released
// version only grows (released-api.test.ts); a breaking change is a new dated version kept ≥ 12 months after its
// successor. The host routing, the WAF path rule and the route folders all read this list. A version is made from its
// predecessor by `node scripts/api-version.mjs <new> --from <old>` and kept equal by its --check (S5a·5).
// =============================================================================

// 2027-01 (S5a·5–6): 2026-12's answers plus `policies`. Not released until S5a·14 dates it (VERSION_RELEASED): until
// then the edge's path rule refuses /2027-01/ on production (ops/firewall.json) and the docs never name it.
export const API_VERSIONS = ['2026-12', '2027-01'] as const
export type ApiVersion = (typeof API_VERSIONS)[number]
export const CURRENT_API_VERSION: ApiVersion = '2026-12'

/** A path on the API host that names a version this build serves: `/2026-12/…`. */
export const isVersionPath = (pathname: string) => API_VERSIONS.some((v) => pathname.startsWith(`/${v}/`))
