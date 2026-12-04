import 'server-only'
import { and, eq, sql } from 'drizzle-orm'
import { PREVIEW_ANSWERS, TOOL_ERRORS } from '@/domains/studio/tools'
import { stopReason } from '@/domains/sites/preview'
import { studioSessions } from '@/lib/db/schema-studio'
import { sitesHosting, type HostingPort } from '@/lib/studio/hosting'
import type { TurnContext } from '@/lib/studio/as-turn'
import type { Tx } from '@/lib/db'
import { refused, type ToolOutcome } from './types'

// =============================================================================
// FILE: src/lib/studio/tools/preview-build.ts — `preview_build`: A PREVIEW OF THE SITE AS THE AGENT LEFT IT (V2a 1·7; plan
// docs/plans/2026-11-24-v2a-builds-and-previews.md § The 1·7 design fix; security review of V2a·1–2, constraints for 1·7).
// The ONE caller of `app_site_create` and `app_site_request` (check:studio): both take the store and the person from the
// turn's own bind, never from the model's input (which is empty) or an id.
//   1. In a bound write: the store's one open site, made at its first preview (`app_site_create`, in a savepoint: a site
//      that exists is fine) and committed even when nothing else happens, so staff can register its repository (1·3);
//      whether it is registered yet; the session's vendor id.
//      Also the site's last build request (its time and why it stopped, if it did): the archive must be newer than that
//      request (Studio pilot 2026-12-04: an output is listed ~5 s after it is written, so an earlier archive was built twice).
//   2. Outside any transaction: the archive the agent wrote to /mnt/session/outputs/ since that request (hosting.archiveReady:
//      a listing, looked for again for up to ~8 s). None: the agent is told to write it, and why the last build stopped.
//   3. In ONE bound write (ADR-0006): `app_site_request` (one in flight a site, 20 a day, a Builder refused) and the
//      outbox `site.build` row for the deployment it made, together. Then the drain is kicked.
// A refusal answers in Studio's pattern (PREVIEW_ANSWERS): what was not done, then the person's words or the one next step.
// =============================================================================

type Code = string
const codeOf = (e: unknown): Code | null => {
  const c = ((e as { cause?: unknown } | null)?.cause ?? e) as { code?: string; message?: string } | null
  return c?.code === 'P0001' && typeof c.message === 'string' ? c.message : null
}
/** A definer's refusal (P0001 with our code) inside a savepoint, so the rest of the write stands; anything else throws. */
async function attempt<T>(tx: Tx, work: (sp: Tx) => Promise<T>): Promise<{ ok: true; value: T } | { ok: false; code: Code }> {
  try { return { ok: true, value: await tx.transaction((sp) => work(sp as unknown as Tx)) } } catch (e) {
    const code = codeOf(e)
    if (code) return { ok: false, code }
    throw e
  }
}

const NOT_READY = new Set(['no_site', 'no_team', 'not_registered', 'wrong_team', 'console_taken', 'console_partner', 'console_site'])
function answerFor(code: Code): ToolOutcome {
  if (code === 'busy') return refused(PREVIEW_ANSWERS.busy)
  if (code === 'daily_cap') return refused(PREVIEW_ANSWERS.dailyCap)
  if (code === 'not_allowed') return refused(PREVIEW_ANSWERS.builder)
  if (NOT_READY.has(code)) return refused(PREVIEW_ANSWERS.notReady)
  if (code === 'no_turn' || code === 'not_found' || code === 'not_bound') return refused(TOOL_ERRORS.window)
  return refused(TOOL_ERRORS.failed)
}

const one = <T>(rows: unknown) => (rows as T[])[0]

export async function previewBuild(ctx: TurnContext, hosting: HostingPort = sitesHosting()): Promise<ToolOutcome> {
  const { tenantId, sessionId } = ctx.turn
  const first = await ctx.write(async (tx) => {
    const made = await attempt(tx, (sp) => sp.execute(sql`select app_site_create() as id`))
    if (!made.ok && made.code !== 'site_exists') return { code: made.code, registered: false, runtimeId: null, last: null }
    const site = one<{ registered: boolean }>(await tx.execute(sql`select repository_id is not null as registered from sites where tenant_id = ${tenantId} and closed_at is null`))
    const [s] = await tx.select({ runtimeId: studioSessions.runtimeId }).from(studioSessions)
      .where(and(eq(studioSessions.tenantId, tenantId), eq(studioSessions.id, sessionId)))
    // The site's last build request (site_deployments_latest's order): its time, and its code if it stopped.
    const last = one<{ at: string | Date; failed_code: string | null }>(await tx.execute(sql`select d.created_at as at, d.failed_code from site_deployments d
      join sites x on x.tenant_id = d.tenant_id and x.id = d.site_id and x.closed_at is null
      where d.tenant_id = ${tenantId} order by d.created_at desc, d.id desc limit 1`))
    return { code: null, registered: site?.registered === true, runtimeId: s?.runtimeId ?? null, last: last ? { at: new Date(last.at), failedCode: last.failed_code } : null }
  })
  if (first.code !== null) return answerFor(first.code)
  if (!first.registered) return answerFor('not_registered')
  if (!first.runtimeId) return refused(TOOL_ERRORS.failed)
  const archive = await hosting.archiveReady(first.runtimeId, first.last?.at ?? null)
  if (archive === 'missing') {
    const why = stopReason(first.last?.failedCode)
    return refused(why ? PREVIEW_ANSWERS.stopped(why) : PREVIEW_ANSWERS.noArchive)
  }
  if (archive === 'too_large') return refused(PREVIEW_ANSWERS.tooLarge)
  const asked = await ctx.write(async (tx) => {
    const r = await attempt(tx, async (sp) => one<{ id: string }>(await sp.execute(sql`select app_site_request(${sessionId}::uuid) as id`))!.id)
    if (r.ok) await hosting.queueBuild(tx, tenantId, r.value)
    return r
  })
  if (!asked.ok) return answerFor(asked.code)
  hosting.kick()
  return { answer: { building: true, note: PREVIEW_ANSWERS.queued }, isError: false }
}
