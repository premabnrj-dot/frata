import { applyEvents as applyEkcodeEvents, dailyEkcode } from '@/lib/db/ekcode'
import { emailDaily } from '@/lib/db/email'
import { processWhatsApp } from '@/lib/modules/communication/webhook'
import { processMux } from '@/lib/video/process'
import { NextResponse } from 'next/server'
import { isCronRequest } from '@/lib/auth/cron'
import { drainOutbox, eachLimited } from '@/lib/outbox/drain'
import { pruneDone } from '@/lib/outbox/prune'
import { addonTrialNotices, deleteEndedBuildKeys, shopsToErase, shopsWithOldPastOrders, shopsWithPendingEvents } from '@/lib/db/platform'
import { processEvents } from '@/lib/orders/payment'
import { ERASE_AFTER_DAYS, eraseAbandoned } from '@/lib/orders/erase'
import { erasePastOrdersOf } from '@/lib/import/store'
import { PAST_ORDER_KEEP_MS } from '@/domains/import/store'
import { errName } from '@/lib/log'
import { runDrafts } from '@/lib/billing/run'
import { collectDue } from '@/lib/billing/collect'
import { issueMonthAuto } from '@/lib/admin/billing'
import { monthStartIST } from '@/domains/time/month'

// ENTRY POINT credential: CRON_SECRET via isCronRequest (scripts/check-actions.mjs).
// The safety-net sweep; the outbox itself drains right after each enqueue (src/lib/outbox/drain.ts).

/** One daily run (60 s; the outbox itself also drains every 5 minutes, /api/cron/drain); shops four at a time: billing drafts until 15 s in, the outbox until 45 s. */
export const maxDuration = 60
const SHOPS_AT_ONCE = 4

export async function GET(request: Request) {
  if (!isCronRequest(request)) return new NextResponse(null, { status: 401 })
  const started = Date.now()
  // First, and on its own: shopper details on online orders never paid go after 90 days (retention), shop by
  // shop in each shop's own transaction — whatever happens to the sweeps below.
  let erased = 0
  try {
    const now = new Date()
    await eachLimited(await shopsToErase(new Date(now.getTime() - ERASE_AFTER_DAYS * 86_400_000)), SHOPS_AT_ONCE, async (tenantId) => {
      const n = await eraseAbandoned(tenantId, now).catch((e) => { console.error('[cron] erase', tenantId, errName(e)); return 0 })
      erased += n // read after the await: four shops run at once
    })
  } catch (e) { console.error('[cron] erase list', errName(e)) }
  // Bring your store's past orders go two years after they were placed (spec § DPDP), shop by shop, whatever happens below.
  try {
    const now = new Date()
    await eachLimited(await shopsWithOldPastOrders(new Date(now.getTime() - PAST_ORDER_KEEP_MS)), SHOPS_AT_ONCE, async (tenantId) => {
      await erasePastOrdersOf(tenantId, now).catch((e) => { console.error('[cron] past orders', tenantId, errName(e)) })
    })
  } catch (e) { console.error('[cron] past orders list', errName(e)) }
  // Billing B0: redraft each shop's invoice (this month until issued, and the month so far). Shadow only: nothing is
  // charged or sent; a failure is logged per shop and never stops the sweeps below.
  let billing = null, issue: Awaited<ReturnType<typeof issueMonthAuto>> | { skipped: 'drafts' } | null = null
  // Billing rework R2 (owner decision 3, 2026-11-15): on the 1st to 3rd IST, THIS month's drafts first with their own
  // budget, then the bills are issued — only when every shop was reached and drafted (one stale draft would refuse the
  // whole month); otherwise the next day's run tries again, and Admin's "Issue all ready" stays.
  const now = new Date(), month = monthStartIST(now)
  if (now.getTime() - month.getTime() < 3 * 86_400_000) {
    try {
      const first = await runDrafts(now, [month], started + 20_000)
      issue = first.failed === 0 && first.skipped === 0 ? await issueMonthAuto(now) : { skipped: 'drafts' }
    } catch (e) { console.error('[cron] billing issue', errName(e)) }
  }
  // At most 15 s more, so the outbox keeps its time; shops not reached are drafted on the next run.
  try { billing = await runDrafts(new Date(), undefined, Date.now() + 15_000) } catch (e) { console.error('[cron] billing', errName(e)) }
  // Billing B3: notices, debit attempts (queued in the outbox below), the day-14 note; settles a lost webhook's attempts.
  let collection = null
  try { collection = await collectDue(new Date(), started + 25_000) } catch (e) { console.error('[cron] collection', errName(e)) }
  // A3: trial reminders are written before the drain, so their emails go out in this run.
  try { await addonTrialNotices() } catch (e) { console.error('[cron] addon trials', errName(e)) }
  // G·2: build keys past their end are deleted daily (they already stopped answering at their end).
  try { await deleteEndedBuildKeys() } catch (e) { console.error('[cron] build keys', errName(e)) }
  const { claimed, sent } = await drainOutbox(started + 45_000)
  // Razorpay and WhatsApp events not yet processed (each is processed at once on arrival; this is only the safety net).
  let events = 0
  await eachLimited(await shopsWithPendingEvents(), SHOPS_AT_ONCE, async (tenantId) => {
    const n = await processEvents(tenantId, 200).catch((e) => { console.error('[cron] events', tenantId, errName(e)); return 0 })
    events += n
  })
  await eachLimited(await shopsWithPendingEvents('whatsapp'), SHOPS_AT_ONCE, async (tenantId) => {
    const n = await processWhatsApp(tenantId, new Date()).catch((e) => { console.error('[cron] whatsapp', tenantId, errName(e)); return 0 })
    events += n
  })
  // Mux events (V1): processed on arrival; this catches a lost after() or a Mux outage.
  await eachLimited(await shopsWithPendingEvents('mux'), SHOPS_AT_ONCE, async (tenantId) => {
    const n = await processMux(tenantId).catch((e) => { console.error('[cron] mux', tenantId, errName(e)); return 0 })
    events += n
  })
  // EkCode (P1): delivery reports not yet applied, then the daily roll-up and retention (ekcode_daily, 0088).
  let ekcode = 0
  try { ekcode = await applyEkcodeEvents(1000); await dailyEkcode() } catch (e) { console.error('[cron] ekcode', errName(e)) }
  // Email (E·0): the day's counts into email_daily; messages after 180 days.
  try { await emailDaily() } catch (e) { console.error('[cron] email', errName(e)) }
  // Sent and dead outbox rows and processed webhook events after 30 days (speed plan 3·6, 3·7): in batches, last, with
  // what time is left (at most 8 s); a backlog goes on the next day.
  let pruned = null
  try { pruned = await pruneDone(Math.min(started + 55_000, Date.now() + 8_000)) } catch (e) { console.error('[cron] prune', errName(e)) }
  return NextResponse.json({ claimed, sent, events, erased, billing, issue, collection, ekcode, pruned })
}
