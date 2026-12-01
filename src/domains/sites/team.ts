// =============================================================================
// FILE: src/domains/sites/team.ts — THE ONE frrata-sites TEAM SLUG AND THE ONE PREVIEW-HOST RULE (V2a 1·9, 1·10; security
// review of V2a·6–10 LOW-3, 2026-12-01). The gate (./gate.ts, src/lib/sites/gate.ts) reads only this origin and sends the
// bypass secret nowhere else; Studio's card (./preview.ts) opens only this origin; the e2e flows read the slug from this
// file. drizzle/0205's app_sites_team_slug() holds the same value (pinned by __tests__/gate.test.ts). Pure.
// =============================================================================

/** frrata-sites' team slug: the same constant as app_sites_team_slug() in drizzle/0205 (pinned by gate.test.ts).
 *  CONFIRM AT 1·0: the owner sends the slug; this line and 0205's change together. */
export const SITES_TEAM_SLUG = 'confirm-at-1-0'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/** The site's preview origin: the row's URL when it is exactly this site's project (`site-<first 8 of the site id>-`) on
 *  this team's `*.vercel.app`, https, host only; else null. The gate sends the bypass only here; the card links only here. */
export function previewOrigin(url: string | null | undefined, siteId: string, slug: string = SITES_TEAM_SLUG): string | null {
  if (!url || !UUID.test(siteId) || !/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(slug)) return null
  const m = /^https:\/\/([a-z0-9-]+)\.vercel\.app$/.exec(url)
  if (!m) return null
  const label = m[1]!
  const project = `site-${siteId.slice(0, 8)}-`
  // One DNS label (≤ 63), the project first, the team's slug last, something between (the deployment's hash or branch).
  if (label.length > 63 || !label.startsWith(project) || !label.endsWith(`-${slug}`)) return null
  if (label.length <= project.length + slug.length + 1) return null
  return `https://${label}.vercel.app`
}
