import 'server-only'
import { ARCHIVE_CAPS, ARCHIVE_NAME } from '@/domains/sites/tar'
import type { Tx } from '@/lib/db'
import { enqueue } from '@/lib/outbox'
import { drainSoon } from '@/lib/outbox/drain'
import { errName } from '@/lib/log'
import type { TurnRef } from './as-turn'
import { managedRuntime } from './runtime-managed'
import { RuntimeError, type StudioRuntime } from './runtime'

// =============================================================================
// FILE: src/lib/studio/hosting.ts — WHAT STUDIO'S preview_build NEEDS FROM HOSTING, BEHIND ONE INTERFACE (plan
// docs/plans/2026-11-22-v3a-runtime.md § The hosting stand-in; V2a plan docs/plans/2026-11-24-v2a-builds-and-previews.md
// 1·7). The tool (src/lib/studio/tools/preview-build.ts) asks the database itself (`app_site_create`,
// `app_site_request`: check:studio pins them to that file); hosting gives it the rest:
//   - `archiveReady`: whether the session has written ARCHIVE_NAME to /mnt/session/outputs/ since the site's last build
//     (a listing, never a download; outside any transaction). Session outputs appear about 5 s after the sandbox writes
//     them (the first pilot builds, 2026-12-04), so an archive missing or no newer than the last build is looked for
//     again every 2 s, for up to about 8 s (ARCHIVE_LOOKS). With no earlier build, any archive counts.
//   - `queueBuild`: the outbox `site.build` row (`{"deployment": id}`, ids only; dedupe `site.build:<id>`) in the tool's
//     own bound write (ADR-0006): the request and its row commit together or not at all.
//   - `kick`: after that write commits, the drain runs now (in `after()` where there is a request; the 5-minute cron
//     sends it otherwise). The sender is src/lib/sites/build-sender.ts.
//   - `latest`: the session's latest preview as hosting recorded it (V2a 1·10 reads the card from src/lib/queries/sites.ts).
// =============================================================================

export type GateVerdict = { passed: boolean; checks: { name: string; ok: boolean }[] }
export type EditableField = { key: string; label: string }
export type Preview = { state: 'queued' | 'building' | 'ready' | 'failed'; url?: string; gate?: GateVerdict; editable?: EditableField[] }

export interface HostingPort {
  /** Whether the session's archive is in its outputs, created after `after` (the site's last build request; null: any),
   *  and within the size cap (a listing only). An older archive alone is `missing`. */
  archiveReady(runtimeId: string, after: Date | null): Promise<'ready' | 'missing' | 'too_large'>
  /** The `site.build` outbox row for a requested deployment, in the caller's bound write. */
  queueBuild(tx: Tx, tenantId: string, deploymentId: string): Promise<void>
  /** After the write commits: send now if this function can. */
  kick(): void
  /** The session's latest preview as hosting last recorded it (a row: never a call out), or null. */
  latest(turn: TurnRef): Promise<Preview | null>
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
/** Looks at the outputs, `waitMs` apart: 5 looks at 2 s is about 8 s, within the tool's time. */
export const ARCHIVE_LOOKS = 5

export function sitesHosting(rt: StudioRuntime = managedRuntime, waitMs = 2_000): HostingPort {
  return {
    async archiveReady(runtimeId, after) {
      for (let i = 0; i < ARCHIVE_LOOKS; i++) {
        try {
          const r = await rt.outputFile(runtimeId, ARCHIVE_NAME, ARCHIVE_CAPS.compressed, true, after)
          if (r === 'too_large') return 'too_large'
          if (r !== null) return 'ready'
        } catch (e) {
          console.error('[studio] outputs', e instanceof RuntimeError ? e.code : errName(e))
          throw e
        }
        if (i < ARCHIVE_LOOKS - 1) await sleep(waitMs)
      }
      return 'missing'
    },
    async queueBuild(tx, tenantId, deploymentId) {
      await enqueue(tx, { tenantId, kind: 'site.build', dedupeKey: `site.build:${deploymentId}`, payload: { deployment: deploymentId } })
    },
    kick() {
      try { drainSoon() } catch { /* not in a request (the cron's advance): /api/cron/drain sends it within 5 minutes */ }
    },
    async latest() { return null },
  }
}
