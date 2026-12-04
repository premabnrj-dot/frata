import { createHmac, timingSafeEqual } from 'node:crypto'

// =============================================================================
// FILE: src/lib/sites/webhook.ts — THE FLEET APP'S DELIVERIES, BEFORE ANYTHING IS STORED: `deployment_status` (V2a 1·8) and
// Vercel's `repository_dispatch` (1·8b, drizzle/0212 app_site_dispatch_store, 2026-12-04). Plan
// docs/plans/2026-11-24-v2a-builds-and-previews.md § Pilot re-cut, the 1·8 constraints). Pure, so it is tested without
// GitHub: the signature on the raw body, and the few fields the store definer reads (drizzle/0209
// app_site_event_store, which checks the shape and the pins again and keys on `deployment_status.id`).
// The pins live in the definer (installation, creator, environment); the route adds the one it alone can see cheaply,
// the repository's owner (`FrrataGit`, ADR-0016 as amended).
// =============================================================================

/** The body cap (CONFIRM AT 1·0 from the measured delivery: the documented shape, the fixture, is about 13 kB). */
export const MAX_BODY = 64 * 1024

/** The GitHub organisation every site repository lives in (ADR-0016 as amended). */
export const SITES_OWNER = 'FrrataGit'

/** The Fleet App's first event (GitHub Deployments; Vercel stopped creating them for frrata-sites, observed 2026-12-04). */
export const DEPLOYMENT_STATUS = 'deployment_status'
/** The event Vercel for GitHub now sends a site repository when a deployment's status changes (V2a 1·8b). */
export const REPOSITORY_DISPATCH = 'repository_dispatch'

/** The dispatch types acted on (vercel.com/docs/git/vercel-for-github § Repository dispatch events, read 2026-12-04);
 *  `ignored`, `skipped`, `promoted` and anything else are answered 200 and dropped. drizzle/0212 holds the same list. */
export const DISPATCH_TYPES = ['vercel.deployment.pending', 'vercel.deployment.success', 'vercel.deployment.ready',
  'vercel.deployment.error', 'vercel.deployment.failed', 'vercel.deployment.canceled'] as const
export type DispatchType = (typeof DISPATCH_TYPES)[number]

const SIG = /^sha256=([0-9a-f]{64})$/

/**
 * `X-Hub-Signature-256: sha256=<hex>` = HMAC-SHA256 of the raw body with the webhook's secret (github/docs
 * `validating-webhook-deliveries.md`). The hex is decoded, the lengths compared, then `timingSafeEqual`. False on an
 * empty secret or anything misshapen.
 */
export function verifyGitHubSignature(raw: string, header: string | null, secret: string): boolean {
  if (!secret || !header || header.length !== 71) return false
  const m = SIG.exec(header)
  if (!m) return false
  const got = Buffer.from(m[1]!, 'hex')
  const want = createHmac('sha256', secret).update(raw, 'utf8').digest()
  return got.length === want.length && timingSafeEqual(got, want)
}

/** What the store definer reads, and nothing else (no sender, no person's details reach the database). */
export type DeploymentStatusDelivery = {
  repository: { id: number }
  installation: { id: unknown }
  deployment: { id: number; sha: unknown; ref: unknown; environment: unknown; creator: { login: unknown } }
  deployment_status: { id: number; state: unknown; environment_url?: unknown }
}

const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null)
/** An id GitHub sent as a JSON number that JavaScript holds exactly (beyond 2^53 a key could name another delivery). */
const safeId = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0

/**
 * The delivery's fields for `app_site_event_store`, or null when it is not one this route takes: not an object, the
 * three ids not exact positive integers, or a repository outside `FrrataGit`. Every other value is passed as sent; the
 * definer checks its shape and its pins.
 */
export function deploymentStatusDelivery(body: unknown): DeploymentStatusDelivery | null {
  const b = obj(body), repo = obj(b?.repository), dep = obj(b?.deployment), st = obj(b?.deployment_status)
  if (!b || !repo || !dep || !st) return null
  if (obj(repo.owner)?.login !== SITES_OWNER) return null
  if (!safeId(repo.id) || !safeId(dep.id) || !safeId(st.id)) return null
  const out: DeploymentStatusDelivery = {
    repository: { id: repo.id },
    installation: { id: obj(b.installation)?.id ?? null },
    deployment: { id: dep.id, sha: dep.sha ?? null, ref: dep.ref ?? null, environment: dep.environment ?? null, creator: { login: obj(dep.creator)?.login ?? null } },
    deployment_status: { id: st.id, state: st.state ?? null },
  }
  if (typeof st.environment_url === 'string') out.deployment_status.environment_url = st.environment_url
  return out
}

/** What `app_site_dispatch_store` reads, and nothing else: ids, the type, the sha and ref, the URL; the sender's login
 *  only (no avatar, no commit author or message, no aliases). */
export type VercelDispatchDelivery = {
  action: DispatchType
  repository: { id: number }
  installation: { id: unknown }
  sender: { login: unknown }
  client_payload: { id: unknown; url: unknown; environment: unknown; git: { sha: unknown; ref: unknown }; project: { id: unknown } }
}

const isDispatchType = (v: unknown): v is DispatchType => typeof v === 'string' && (DISPATCH_TYPES as readonly string[]).includes(v)

/**
 * A `repository_dispatch` delivery's fields for `app_site_dispatch_store`, or null when it is not one this route takes:
 * not an object, a type outside DISPATCH_TYPES, no `client_payload`, a repository id JavaScript cannot hold exactly, or
 * a repository outside `FrrataGit`. Every other value is passed as sent; the definer checks the shape and the pins
 * (installation, `vercel[bot]`, a preview, the site's own project).
 */
export function vercelDispatchDelivery(body: unknown): VercelDispatchDelivery | null {
  const b = obj(body), repo = obj(b?.repository), cp = obj(b?.client_payload)
  if (!b || !repo || !cp || !isDispatchType(b.action)) return null
  if (obj(repo.owner)?.login !== SITES_OWNER) return null
  if (!safeId(repo.id)) return null
  const git = obj(cp.git), project = obj(cp.project)
  return {
    action: b.action,
    repository: { id: repo.id },
    installation: { id: obj(b.installation)?.id ?? null },
    sender: { login: obj(b.sender)?.login ?? null },
    client_payload: { id: cp.id ?? null, url: cp.url ?? null, environment: cp.environment ?? null,
      git: { sha: git?.sha ?? null, ref: git?.ref ?? null }, project: { id: project?.id ?? null } },
  }
}
