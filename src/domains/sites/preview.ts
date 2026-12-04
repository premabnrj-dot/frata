// =============================================================================
// FILE: src/domains/sites/preview.ts — WHAT STUDIO'S PREVIEW CARD SHOWS FOR A STORE'S SITE (V2a 1·10; plan
// docs/plans/2026-11-24-v2a-builds-and-previews.md § Pilot re-cut, § 1·10 as built; workbench mockup 2026-11-22 screen 1,
// `.cbar`, the Checks `.chk` rows and the Versions `.ver` rows). Derived on the server from the deployments' states
// (state.ts), newest first. A build's number is its place among the site's builds (`v7`, row_number in the read). The
// gate's verdict reaches the browser only as rows of OUR words and numbers, parsed here against a closed schema: never a
// path, a code or a byte of the site's text. The one link it may open is the site's own preview origin (./team.ts). Pure.
// Client code imports this file's TYPES only (gate.ts's lists must never reach a browser chunk).
// =============================================================================

import { z } from 'zod'
import { CHECK_WORDS as C, PREVIEW_WORDS as P } from '@/domains/studio/preview-words'
import type { DeploymentState } from './state'
import { previewOrigin } from './team'

/** The address "Open preview" opens, or null: exactly the site's own preview origin (`site-<8>-…-<team slug>.vercel.app`,
 *  https, host only), the gate's rule. */
export const previewLink = (url: string | null | undefined, siteId: string): string | null => previewOrigin(url, siteId)

/** A deployment as the card reads it (server side): no `checks` here; the shown row's verdict comes apart. */
export type PreviewRow = {
  id: string
  /** The build's number among the site's builds, oldest first (v1, v2, …). */
  version: number
  /** The server's wording of the build's time (`momentIN`): the browser formats nothing. */
  when: string
  url: string | null
  checksPassed: boolean | null
  state: DeploymentState
  /** Why it stopped, as stored (server side only: the card carries the words, never the code). */
  failedCode?: string | null
}

/** One check as the browser draws it: our words and numbers only. */
export type CheckRow = { ok: boolean; name: string; line: string }

/** Why a build stopped, in the person's words, from its stored `failed_code` (the site.build sender's refusals and
 *  Vercel's ends, `build_<state>`); null for a code with no plain reason (the card's title says enough). */
export function stopReason(code: string | null | undefined): string | null {
  switch (code) {
    case 'no_changes': return P.stop.why.noChanges
    case 'no_archive': return P.stop.why.noArchive
    case 'path_policy': return P.stop.why.pathPolicy
    case 'build_failure': case 'build_error': return P.stop.why.build
    default: return null
  }
}

/** none: draw nothing; not_set_up: the site has no repository yet. The rest follow the newest deployment. */
export type CardState = 'none' | 'not_set_up' | 'queued' | 'building' | 'ready' | 'failed' | 'stale' | 'canceled'
export type PreviewCard = {
  state: CardState
  /** The newest ready preview, kept while a newer build runs or fails. */
  shown: { id: string; version: number; link: string | null; checksPassed: boolean | null } | null
  /** The shown preview's checks as rows, failures first; null when there is no verdict to draw (not checked, a Builder,
   *  or a verdict this version can't read): then Checks draws one row from checksPassed. */
  checks: CheckRow[] | null
  /** How many checks of the shown preview are to fix (the Checks tab's count and rail note); 0 with no rows. */
  toFix: number
  /** What the shell says when the card moves to this state (saidFor). */
  said: string | null
  /** Why the newest build stopped (stopReason), the stop card's line; null when it didn't fail or has no plain reason. */
  reason: string | null
}

const OF: Record<DeploymentState, CardState> = {
  requested: 'queued', building: 'building', ready: 'ready', failed: 'failed', canceled: 'canceled', stale: 'stale',
  // The newest row has no later row, so it is never superseded; a stray one reads as queued.
  superseded: 'queued',
}

// The gate's verdict (src/domains/sites/gate.ts CheckItem, checks_version 1), closed: anything else reads as no rows.
const ITEM = z.strictObject({
  id: z.enum(['host', 'answers', 'linked', 'own_scripts', 'first_load', 'no_cost', 'no_key', 'noindex', 'robots_blocks']),
  page: z.enum(['home', 'product', 'collection', 'robots', 'scripts']),
  ok: z.boolean(),
  status: z.number().int().min(100).max(599).optional(),
  kb: z.number().min(0).max(1_000_000).optional(),
  count: z.number().int().min(0).max(1_000_000).optional(),
  // Our own validated path (`/products/<handle>`): read past, never sent on (the handle is the site's text).
  path: z.string().max(200).optional(),
  skipped: z.literal(true).optional(),
})
const VERDICT = z.strictObject({ v: z.literal(1), items: z.array(ITEM).max(64) })
type Item = z.infer<typeof ITEM>

/** The rows the gate's ids fold into, in the mockup's order of what matters most. */
const GROUPS = [
  ['host', ['host']], ['answers', ['answers']], ['linked', ['linked']], ['first_load', ['first_load']], ['own_scripts', ['own_scripts']],
  ['no_cost', ['no_cost']], ['no_key', ['no_key']], ['hidden', ['noindex', 'robots_blocks']],
] as const satisfies readonly (readonly [keyof typeof C, readonly Item['id'][]])[]

const pages = (items: Item[]) => [...new Set(items.map((i) => C.page[i.page]))].join(', ')

function lineOf(group: (typeof GROUPS)[number][0], items: Item[], ok: boolean): string {
  if (group === 'first_load') {
    const kb = items.find((i) => i.kb !== undefined)?.kb
    const unread = items.find((i) => i.count)?.count
    if (!ok && unread) return `${unread} ${C.unread}`
    if (kb === undefined) return ok ? C.passes : C.noAnswer
    return ok ? `${kb} ${C.firstLoad} · ${C.passes}` : `${kb} ${C.firstLoad}. ${C.limit} 120 kB.` // 120: GATE_LIMITS.firstLoadKb (gate.ts stays out of client chunks)
  }
  if (ok) return C.passes
  const bad = items.filter((i) => !i.ok)
  switch (group) {
    case 'host': return C.notOurs
    case 'answers': return bad.map((i) => `${C.page[i.page]} · ${i.status === 401 || i.status === 403 ? C.locked : i.status ?? C.noAnswer}`).join(', ')
    case 'linked': return C.noLink
    case 'own_scripts': return `${bad.reduce((a, i) => a + (i.count ?? 0), 0)} ${C.elsewhere}`
    case 'no_cost': case 'no_key': return `${C.foundOn} ${pages(bad)}`
    case 'hidden': return `${C.notHidden} ${pages(bad)}`
  }
}

/** The shown preview's verdict as rows of our words, failures first; null when it isn't one this version reads. */
export function checkRows(checks: unknown): CheckRow[] | null {
  const v = VERDICT.safeParse(checks)
  if (!v.success) return null
  const rows: CheckRow[] = []
  for (const [group, ids] of GROUPS) {
    const items = v.data.items.filter((i) => (ids as readonly string[]).includes(i.id))
    if (!items.length) continue
    const ok = items.every((i) => i.ok)
    rows.push({ ok, name: C[group], line: lineOf(group, items, ok) })
  }
  return rows.length ? [...rows.filter((r) => !r.ok), ...rows.filter((r) => r.ok)] : null
}

/** `registered`: the site's repository is set (null: not known, a Builder's read). `checks`: the shown (newest ready)
 *  row's verdict as read (a Builder reads none). */
export function previewCardOf(p: { siteId: string | null; registered: boolean | null; rows: readonly PreviewRow[]; checks?: unknown }): PreviewCard {
  const latest = p.rows[0]
  if (!latest || !p.siteId) return { state: p.registered === false ? 'not_set_up' : 'none', shown: null, checks: null, toFix: 0, said: null, reason: null }
  const ready = p.rows.find((r) => r.state === 'ready')
  const shown = ready ? { id: ready.id, version: ready.version, link: previewLink(ready.url, p.siteId), checksPassed: ready.checksPassed } : null
  const checks = shown && shown.checksPassed !== null ? checkRows(p.checks) : null
  // No rows (a Builder, an unread verdict): no count, since none is known; Checks still says "To fix".
  const toFix = checks ? checks.filter((c) => !c.ok).length : 0
  const state = OF[latest.state]
  return { state, shown, checks, toFix, said: saidFor(state), reason: state === 'failed' ? stopReason(latest.failedCode) : null }
}

/** What a Versions row wears beside its number: "Preview" on the shown one, else the build's own state (Studio screen
 *  mockup 2026-12-02: an earlier ready build says Earlier; one running is Building in the working blue). */
export function rowChip(r: Pick<PreviewRow, 'id' | 'state'>, shownId: string | null): { tone: 'ok' | 'neutral' | 'danger' | 'warn' | 'info'; words: string } | null {
  if (r.id === shownId) return { tone: 'ok', words: P.tag }
  switch (r.state) {
    case 'requested': case 'building': return { tone: 'info', words: P.building }
    case 'ready': return { tone: 'neutral', words: P.row.earlier }
    case 'failed': return { tone: 'danger', words: P.row.failed }
    case 'stale': return { tone: 'warn', words: P.row.stale }
    case 'canceled': return { tone: 'neutral', words: P.row.canceled }
    default: return null
  }
}

/** The words said when the card moves to `state` (the shell's polite region), or null. */
export function saidFor(state: CardState): string | null {
  switch (state) {
    case 'queued': case 'building': return P.said.building
    case 'ready': return P.said.ready
    case 'failed': case 'stale': case 'canceled': return P.stop[state]
    default: return null
  }
}
