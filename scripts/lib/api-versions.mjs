// The Storefront API's versions as the gates read them (S5a·5): parsed from src/domains/storefront-api/versions.ts,
// newest last, so check:tenant's and check:actions' keyless entry (`<v>/openapi.json/route.ts`) and api-version's --check
// follow the one list instead of a literal. A parse that finds no version throws: a gate never passes on an empty list.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export function apiVersions(root = '.') {
  const src = readFileSync(join(root, 'src/domains/storefront-api/versions.ts'), 'utf8')
  const list = [...src.matchAll(/API_VERSIONS\s*=\s*\[([^\]]*)\]/g)].flatMap((m) => [...m[1].matchAll(/'(\d{4}-\d{2})'/g)].map((x) => x[1]))
  if (!list.length) throw new Error('found no version in API_VERSIONS (src/domains/storefront-api/versions.ts)')
  return list
}

/** Each version's keyless route: its published description (no key, no shop data). */
export const openApiRoutes = (root = '.') => apiVersions(root).map((v) => `src/app/api/storefront/${v}/openapi.json/route.ts`)
