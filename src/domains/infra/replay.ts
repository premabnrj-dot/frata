// =============================================================================
// FILE: src/domains/infra/replay.ts — HOW LONG A WEBHOOK'S KEY OUTLIVES IT, AND HOW OLD AN EVENT MAY ARRIVE (speed plan
// 3·6, tenancy audit LOW 2026-11-30). Pure.
//
// A stored event's own key (webhook_events.event_key) is what makes a provider's retry a no-op. Processed events go
// after PRUNE_WINDOW_MS (app_prune_done, drizzle/0202, the same 30 days in SQL), so an event older than that would no
// longer meet its key. Each provider is therefore refused well before that, by a time the provider signed:
//   Mux     the signature's own `t`, within 5 minutes (src/lib/video/webhook.ts);
//   SES     the SNS message's Timestamp, within an hour (src/lib/email/sns.ts);
//   Razorpay the event's `created_at` (Razorpay retries for 24 hours), and
//   Meta    each entry's `time` (Meta retries for 7 days): both within EVENT_MAX_AGE_MS here.
// =============================================================================

export const PRUNE_WINDOW_MS = 30 * 86_400_000
/** Meta's 7 days of retries and a day's margin; far inside the prune window (a test holds both). */
export const EVENT_MAX_AGE_MS = 8 * 86_400_000

/** True when a provider's event time (unix seconds) is past EVENT_MAX_AGE_MS. No time, or one that is not a number: false. */
export function tooOld(atSeconds: unknown, nowMs: number): boolean {
  return typeof atSeconds === 'number' && Number.isFinite(atSeconds) && nowMs - atSeconds * 1000 > EVENT_MAX_AGE_MS
}
