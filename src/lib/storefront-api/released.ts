import { VERSION_RELEASED } from '@/domains/storefront-api/admin-view'
import type { ApiVersion } from '@/domains/storefront-api/versions'

// =============================================================================
// FILE: src/lib/storefront-api/released.ts — THE SECOND LOCK ON A VERSION NOT RELEASED YET (S5a·6b; api-contract
// review MINOR 2, security review LOW-1).
//
// The first lock is the edge's path rule (ops/firewall.json, held in the Vercel dashboard by hand): on production it
// refuses every path outside a released version. This one is in the app: on production, a version whose
// VERSION_RELEASED is null answers the one 404, from apiRequest and from its openapi.json, whatever the edge let
// through. VERCEL_ENV is fixed for a deployment, so a cached route still reads nothing of the request. Previews, local
// runs and the int tests (no VERCEL_ENV, or 'preview') still reach it.
// =============================================================================

/** True when this deployment must not answer `version`: production, and the version has no release date yet. */
export const closedHere = (version: ApiVersion, env: string | undefined = process.env.VERCEL_ENV): boolean =>
  env === 'production' && VERSION_RELEASED[version] === null

/** The one refusal body every Storefront API route answers (request.ts). */
export const NOT_FOUND = JSON.stringify({ error: 'not_found' })

/** The published description of `version` (its openapi.json route), or the one 404 where the version is closed. */
export function describeVersion(version: ApiVersion, describe: () => unknown): Response {
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*', 'X-Content-Type-Options': 'nosniff', 'Frrata-Api-Version': version }
  if (closedHere(version)) return new Response(NOT_FOUND, { status: 404, headers })
  return new Response(JSON.stringify(describe()), { headers })
}
