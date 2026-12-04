import 'server-only'
import { createHash } from 'node:crypto'
import { sql, type SQL } from 'drizzle-orm'
import { after } from 'next/server'
import { db } from './index'
import { errName } from '@/lib/log'

// =============================================================================
// FILE: src/lib/db/rate-limit.ts
//
// ABUSE LIMITS: a fixed-window counter per (action, subject). The subject — an
// email, an IP, a phone — is stored only as a sha256, never as itself
// (rate_limits holds no personal data). Platform scope: no tenant.
// A database error ALLOWS the request: a limiter that fails closed would stop
// every sign-in when the database hiccups, and Supabase keeps its own limits.
// =============================================================================

export type Limit = { action: string; max: number; windowSeconds: number }

export const LIMITS = {
  sendCodeEmail: { action: 'send_code:email', max: 5, windowSeconds: 3600 },
  sendCodeIp: { action: 'send_code:ip', max: 20, windowSeconds: 3600 },
  verifyCodeEmail: { action: 'verify_code:email', max: 10, windowSeconds: 900 },
  createShopIp: { action: 'create_shop:ip', max: 5, windowSeconds: 3600 },
  // Partner teams T1a (security review 2026-11-12): an owner sends at most 20 team invites an hour; fail closed.
  partnerInvite: { action: 'partner_invite:owner', max: 20, windowSeconds: 3600 },
  // Builders T1c (security review L11): an owner changes Lead ↔ Builder at most 30 times an hour; fail closed.
  partnerRole: { action: 'partner_role:owner', max: 30, windowSeconds: 3600 },
  // Settings › People (security re-review H1, 2026-11-23): invitations a person sends, and a store sends, an hour; and a
  // person's day. Counted before any check, failing closed. Per recipient is capped in SQL (app_people_mail).
  peopleInvitePerson: { action: 'people_invite:person', max: 20, windowSeconds: 3600 },
  peopleInviteStore: { action: 'people_invite:store', max: 20, windowSeconds: 3600 },
  peopleInviteDay: { action: 'people_invite:day', max: 50, windowSeconds: 86400 },
  checkAddressUser: { action: 'check_address:user', max: 120, windowSeconds: 600 },
  // Sign-up's address check before sign-in (O1·7), all three failing closed (an answer of `limited` costs a person
  // nothing): per network (a name typed with the 300 ms pause is ~10 checks; a carrier NAT shares an address), per IPv6
  // /48 (one site's many /64s), and across Frrata (5 a second; bounds enumeration through many networks).
  addressOpenIp: { action: 'address_open:ip', max: 60, windowSeconds: 600 },
  addressOpenNet: { action: 'address_open:net', max: 300, windowSeconds: 600 },
  addressOpenAll: { action: 'address_open:all', max: 3000, windowSeconds: 600 },
  // Checkout (1C). Subjects are "<tenant>:<ip>" or "<tenant>:<phone>" (hashed with the action below). Mobile networks share IPs: generous per IP.
  // Speed 2·7 (M5; security review M6): a carrier NAT puts many shoppers behind one address, so a network's ceiling is 5×
  // what one bag gets. Inside it each bag (a token the server issued and signed: src/lib/http/bag-token.ts) has the old
  // per-network number of its own. The network stays the ceiling: a token is counted only once its network was within,
  // so a new token per try buys nothing past it; a client that sends no token gets the network's whole ceiling (a known
  // choice: the phone's limit still holds placements). No /48 bucket for the quote: it writes nothing, so a /48 could be
  // locked out by a few /64s' failing tries (security review of 2·5, M1). /api/shop/pincode shares the network bucket.
  quoteIp: { action: 'shop_quote:ip', max: 1500, windowSeconds: 600 },
  quoteBag: { action: 'shop_quote:bag', max: 300, windowSeconds: 600 },
  // Delivery Zones: the product page's PIN code check, apart from checkout's quote budget (security review L1).
  deliveryIp: { action: 'shop_delivery:ip', max: 120, windowSeconds: 600 },
  // Placing (fail closed), as the quote: a network's ceiling 4× the old 30 an hour for carrier NAT, each bag the old 30, a
  // /48 600 — counted, and given back on every try that writes no order (so it counts orders, never a /48's failing
  // tries). The phone's 5 orders an hour (below) still bounds what any one number places.
  placeOrderIp: { action: 'shop_place:ip', max: 120, windowSeconds: 3600 },
  placeOrderBag: { action: 'shop_place:bag', max: 30, windowSeconds: 3600 },
  placeOrderSite: { action: 'shop_place:site', max: 600, windowSeconds: 3600 },
  placeOrderPhone: { action: 'shop_place:phone', max: 5, windowSeconds: 3600 },
  payIp: { action: 'shop_pay:ip', max: 60, windowSeconds: 600 },
  // The order page reads (and re-reads every 8 s while a payment is confirming) in its own bucket, so its polling never
  // spends what /pay, /retry and /cod need (security review 2026-11-11 LOW-5).
  viewIp: { action: 'shop_view:ip', max: 120, windowSeconds: 600 },
  /** The shopper's invoice PDF (Documents D2): per shop and IP, failing closed. */
  invoiceIp: { action: 'shop_invoice:ip', max: 20, windowSeconds: 600 },
  // Offer codes that did not apply, per shop and IP ("<tenant>:<ip>"): guessing stops; fail closed. No per-shop block,
  // so one guesser cannot switch off a shop's real codes (offers plan review 11).
  codeIp: { action: 'shop_code:ip', max: 20, windowSeconds: 600 },
  // Once per code per IP per window: the same code re-sent with every re-price counts once (impact review).
  codeSeen: { action: 'shop_code:seen', max: 1, windowSeconds: 600 },
  // Upload tokens per shop (security review S11): four widths per photo, so 200 photos an hour; Frrata pays for storage.
  uploadShop: { action: 'upload:shop', max: 800, windowSeconds: 3600 },
  // Photos by file name (product import PI·2, its own bucket: plan 2026-11-12 § Changes to the spec): a photo counts
  // once, at its first size (400 wide), which alone writes its start; its larger sizes ride on it, at most 3 more.
  // 500 photos an hour a shop (60 products × 4 photos in 10 minutes, twice over), 2,000 a day. All fail closed.
  importPhotoShop: { action: 'upload_import:shop', max: 500, windowSeconds: 3600 },
  importPhotoShopDay: { action: 'upload_import:shop_day', max: 2000, windowSeconds: 86400 },
  importPhotoStart: { action: 'upload_import:start', max: 1, windowSeconds: 3600 },
  importPhotoSizes: { action: 'upload_import:photo', max: 3, windowSeconds: 3600 },
  // PDF documents (Documents D1, security review 2026-11-08): a render is CPU; per member and per shop, fail closed.
  pdfMember: { action: 'pdf:member', max: 30, windowSeconds: 600 },
  // Orders' instant search and filter values (Neel N1c, security review 2026-11-13): a key every 150 ms is ~400 in 10
  // minutes of steady typing; past that it is a script. Per member, failing open (a list is never worse than the page).
  ordersReadMember: { action: 'orders_read:member', max: 600, windowSeconds: 600 },
  // Quick look reads an order's address and phone: one person looking reads ~120 in 10 minutes; fails closed.
  peekMember: { action: 'orders_peek:member', max: 120, windowSeconds: 600 },
  // Own domains D2·10 (security review 2026-11-09): claims per member and shop; the dialog's 15 s check per member,
  // shop and IP bucket, and one budget for all shops (Vercel reads and DoH are shared); all fail closed.
  domainClaimMember: { action: 'domain_claim:member', max: 20, windowSeconds: 3600 },
  domainClaimShop: { action: 'domain_claim:shop', max: 20, windowSeconds: 3600 },
  domainClaimIp: { action: 'domain_claim:ip', max: 30, windowSeconds: 3600 },
  domainClaimAll: { action: 'domain_claim:all', max: 300, windowSeconds: 3600 },
  domainCheckMember: { action: 'domain_check:member', max: 120, windowSeconds: 600 },
  domainCheckShop: { action: 'domain_check:shop', max: 160, windowSeconds: 600 },
  domainCheckIp: { action: 'domain_check:ip', max: 200, windowSeconds: 600 },
  domainCheckAll: { action: 'domain_check:all', max: 3000, windowSeconds: 600 },
  pdfShop: { action: 'pdf:shop', max: 120, windowSeconds: 600 },
  // Product import (PI·1, security review 2026-11-12): each Check reads a chunk of up to 512 kB by the rules; per shop,
  // fail closed. A 600-product file is a few chunks; a re-match reads them all again.
  importCheckShop: { action: 'import_check:shop', max: 600, windowSeconds: 3600 },
  // GST exports (GST app G1): a period's documents rendered whole; per member, fail closed.
  gstExportMember: { action: 'gst_export:member', max: 30, windowSeconds: 600 },
  deliveryExportMember: { action: 'delivery_export:member', max: 30, windowSeconds: 600 },
  // Email (E·2; security review H4/M5), all failing closed. An address given at checkout: per shop and across shops,
  // so nobody can use shops to bomb an inbox (over the limit, the order is placed without the email). Test sends per
  // member; Send again and Email the invoice per order and kind (once in 10 minutes, three a day).
  orderEmailShop: { action: 'order_email:shop', max: 3, windowSeconds: 3600 },
  orderEmailGlobal: { action: 'order_email:global', max: 15, windowSeconds: 3600 },
  emailTestMember: { action: 'email_test:member', max: 5, windowSeconds: 3600 },
  emailResendShort: { action: 'email_resend:short', max: 1, windowSeconds: 600 },
  emailResendDay: { action: 'email_resend:day', max: 3, windowSeconds: 86400 },
  /** "Email me new drops" (E·2): per shop and IP, failing closed. */
  emailDropsIp: { action: 'email_drops:ip', max: 20, windowSeconds: 3600 },
  // GST filing OTPs (G2): each asks the portal to text the shop's mobile; per shop, fail closed.
  gstOtpShop: { action: 'gst_otp:shop', max: 10, windowSeconds: 3600 },
  // OTPs typed (verify, file): a guess loop stops at the server, before the portal (security review M2).
  gstOtpTry: { action: 'gst_otp_try:shop', max: 8, windowSeconds: 900 },
  // Order edit (OE·1, security review 2026-11-12), per member: opening the editor and its search read a shop's catalogue
  // with stock; a save and an Undo lock the order and its variants. Save and Undo fail closed; the reads fail open.
  orderEditLoad: { action: 'order_edit:load', max: 120, windowSeconds: 600 },
  orderEditFind: { action: 'order_edit:find', max: 300, windowSeconds: 600 },
  orderEditSave: { action: 'order_edit:save', max: 60, windowSeconds: 600 },
  orderEditUndo: { action: 'order_edit:undo', max: 60, windowSeconds: 600 },
  // Frrata's billing gateway (B3 security review): each start makes a gateway customer or order; per member, fail closed.
  billingMember: { action: 'billing:member', max: 10, windowSeconds: 600 },
  // Sign-up WhatsApp codes (trials TR1, R2): per person, per phone and per IP; fail closed (a code costs Frrata a message).
  signupCodeUser: { action: 'signup_code:user', max: 5, windowSeconds: 3600 },
  signupCodePhone: { action: 'signup_code:phone', max: 3, windowSeconds: 3600 },
  signupCodeIp: { action: 'signup_code:ip', max: 20, windowSeconds: 3600 },
  // A day's cap too (security review TR1): no one's WhatsApp is flooded with codes, and Frrata's sender rating holds.
  signupCodePhoneDay: { action: 'signup_code:phone_day', max: 5, windowSeconds: 86400 },
  signupCodeUserDay: { action: 'signup_code:user_day', max: 8, windowSeconds: 86400 },
  signupCodeAll: { action: 'signup_code:all', max: 300, windowSeconds: 3600 },
  // Share cards drawn per shop (search and sharing S1·3): a drawn card is stored and cached, so this bounds misuse
  // (odd paths cannot reach it), not real sharing. Fails closed.
  ogRender: { action: 'og:render', max: 200, windowSeconds: 3600 },
  ogRenderIp: { action: 'og:render:ip', max: 60, windowSeconds: 3600 },
  // Video uploads (V1, security review 2026-11-09 finding 1): each start asks Mux for an upload URL (a bucket of 20 per
  // environment, shared by every shop) and can cost a month's storage; per member, and for all of Frrata. Fail closed.
  // The per-shop day and month caps count the shop's own videos rows (src/lib/queries/videos.ts).
  videoStartMember: { action: 'video_start:member', max: 10, windowSeconds: 600 },
  videoStartAll: { action: 'video_start:all', max: 200, windowSeconds: 3600 },
  // Product videos (PV·1): their own keys, so a shop's product uploads never use up the Look's (impact review 2026-11-10).
  productVideoStartMember: { action: 'product_video_start:member', max: 10, windowSeconds: 600 },
  productVideoStartAll: { action: 'product_video_start:all', max: 200, windowSeconds: 3600 },
  // EkCode (P1; security review): starting a sign-in from a shop (per network); every ekcode.in API call (per network);
  // a proof-of-work nonce is used once. All fail closed: a code costs Frrata a message.
  ekStartIp: { action: 'ek_start:ip', max: 30, windowSeconds: 600 },
  ekApiIp: { action: 'ek_api:ip', max: 120, windowSeconds: 600 },
  ekPowNonce: { action: 'ek_pow:nonce', max: 1, windowSeconds: 900 },
  ekShopMeIp: { action: 'ek_me:ip', max: 120, windowSeconds: 600 },
  // A sell-out's catalogue purge, once per shop in 30 s across every server instance (speed review 2026-11-11: the
  // per-instance debounce let 10 instances purge 10 times at a drop). Fails open: a missed debounce only purges.
  soldOutPurge: { action: 'sold_out_purge:shop', max: 1, windowSeconds: 30 },
  // A sell-out inside a window already purged queues ONE trailing purge at the window's end, across every instance
  // (shopper batch 2026-11-12: a second sell-out within 30 s was dropped until the 60 s backstop). Fails open too.
  soldOutTrail: { action: 'sold_out_trail:shop', max: 1, windowSeconds: 30 },
  // V1 content (plan docs/plans/2026-11-15-v1-content.md): a store's content saves, counted first and given back when the
  // save is refused (a refused partner never spends the owner's), failing closed; Undo has its own bucket so a store at its limit
  // can still undo. The purge pair works as soldOutPurge/soldOutTrail do, for the `content` scope.
  contentSave: { action: 'content_save:shop', max: 30, windowSeconds: 60 },
  contentUndo: { action: 'content_undo:shop', max: 30, windowSeconds: 60 },
  contentPurge: { action: 'content_purge:shop', max: 1, windowSeconds: 30 },
  // One brand record (one-address P1·3): saves, decisions and Undo counted like content's, failing closed; an SVG logo's
  // upload through Frrata's server (it is cleaned there) has its own, smaller bucket.
  brandSave: { action: 'brand_save:shop', max: 30, windowSeconds: 60 },
  brandUndo: { action: 'brand_undo:shop', max: 30, windowSeconds: 60 },
  brandSvg: { action: 'brand_svg:shop', max: 20, windowSeconds: 600 },
  contentTrail: { action: 'content_trail:shop', max: 1, windowSeconds: 30 },
  // The Storefront API (V1 SA0, security and unit-economics reviews 2026-11-15), all failing closed. Unknown keys per
  // network and per key hash (counted after a lookup misses, on the dynamic tree); test keys per key (G·1); a live
  // key's search per key (K·2); keys made per shop (each is a new set of cached copies).
  apiMissIp: { action: 'api_miss:ip', max: 300, windowSeconds: 600 },
  // G·1 (Studio plan G-a, G27; spec docs/specs/2026-11-16-studio-agent.md § 5): one key hash that keeps missing (a
  // deleted or expired key on a stale preview) is refused on its own before its misses can fill its network's count,
  // so one stale site never blocks every site leaving the same addresses.
  apiMissKey: { action: 'api_miss:key', max: 30, windowSeconds: 600 },
  // G·1: test and build keys are limited per key only (previews and sessions share their host's outbound addresses, so a
  // per-network limit throttled every partner at once): 300 reads a minute a key, search included.
  // The arithmetic (orchestrator ruling C7, 2026-11-22): shoppers never read through these keys (a Test key stops when the
  // store opens; a festive day's pilot traffic, ~7.5k orders, is on its Live key: cached copies, never this limit). A
  // key's readers are people checking a build. The starter keeps a deployed Test key's reads 15 s per address, so one
  // server instance asks each address at most 4 times a minute; a page reads ~3 addresses (shop, content, the page's
  // own). 300 a minute = 25 distinct pages a minute per instance, or 5 people each opening a new page every 12 s. 10× a
  // usual review (one person, ~2 new pages a minute, 6 addresses, 24 reads) is 240, under 300. A Studio session's
  // agent reads uncached (the build key's header tree) and is held by its own turn rate, well under 5 reads a second.
  // Past it: 429 with Retry-After 60, never a 500.
  apiTestKey: { action: 'api_test:key', max: 300, windowSeconds: 60 },
  // Owner call 7 (2026-12-04, Starter 1 K·2): a live key's search is counted per key (the shop), not per network address: a
  // partner's website reads from its host's shared outbound addresses, so a per-network count throttled every shop on them
  // at once, and a shop's own shoppers (all behind its server) spent one address's count. 600 distinct searches a minute
  // a key (the CDN answers a repeated q for 60 s without reaching this); past it 429 with Retry-After 60.
  apiSearchKey: { action: 'api_search:key', max: 600, windowSeconds: 60 },
  // Security review MED-1 (2026-12-04): and per key AND address ("<keyId>:<ip>"), counted before the key's, so one address cannot
  // take a shop's whole 600; a botnet on one key is answered by rotating the key. Fails closed.
  apiSearchKeyIp: { action: 'api_search:key_ip', max: 300, windowSeconds: 60 },
  // SA1b D·4: a preview (a token-bound draft), per key: sites share their host's outbound addresses, so one store's
  // previews never spend another's (security review 2026-11-16, LOW-2). Fails closed like every API limit.
  apiPreviewKey: { action: 'api_preview:key', max: 30, windowSeconds: 60 },
  apiKeyCreateShop: { action: 'api_key_create:shop', max: 10, windowSeconds: 3600 },
  // G·2: build keys minted per store (a session, a preview, a developer's computer each make one), failing closed.
  apiBuildKeyShop: { action: 'api_build_key:shop', max: 30, windowSeconds: 3600 },
  // Studio V3a: a person's Sends (each one a turn under the spend caps) and Stops, failing closed.
  studioSendUser: { action: 'studio_send:user', max: 60, windowSeconds: 3600 },
  // V3b K6 row 3: Studio's reads of Anthropic's events across Frrata (one subject), 600 a minute as 100 every 10 s (a
  // full window stalls 10 s at most; speed review 2026-11-29, MED-1), failing closed: past it an advance waits for its
  // next trigger (70 sessions read about 910 a minute; speed review of V3a, MED-3).
  studioAnthropicRead: { action: 'studio_anthropic:read', max: 100, windowSeconds: 10 },
  // G·3, a developer's device sign-in, all failing closed: starts per network (each is a row for 10 minutes), the CLI's
  // polls per network first (any 43-character string is a well-formed secret) then per device (one every 5 s for 10
  // minutes is 120). The page (four screens § 2: "Too many tries. Wait a minute."), per person a minute: Check code (a
  // code is 28^8 ≈ 3.8e11, so 10 a minute guesses nothing) and Give key (each asks the device for a passkey).
  deviceStartIp: { action: 'device_start:ip', max: 20, windowSeconds: 600 },
  devicePollIp: { action: 'device_poll:ip', max: 600, windowSeconds: 600 },
  devicePollDevice: { action: 'device_poll:device', max: 150, windowSeconds: 600 },
  deviceCheckPerson: { action: 'device_check:person', max: 10, windowSeconds: 60 },
  deviceGivePerson: { action: 'device_give:person', max: 5, windowSeconds: 60 },
  // Ask the owner (PP1): per person in a store ("<tenant>:<user>"), failing closed. The definer writes at most one line a
  // page an India day, so this only bounds the calls (four pages, a few retries).
  askOwner: { action: 'ask_owner:member', max: 20, windowSeconds: 3600 },
  // S5a·4 (security review LOW 1): a save of the policy pages' own words, per store, failing closed. Each save purges the
  // store's settings entry, so ten a minute bounds the purges an editor (or a script) can cause. Counted only after PP1's
  // lock (S5a·4c), so a partner the lock refuses never spends the owner's ten.
  policySave: { action: 'policy_save:shop', max: 10, windowSeconds: 60 },
} as const satisfies Record<string, Limit>

const keyOf = (limit: Limit, subject: string) => createHash('sha256').update(`${limit.action}:${subject.trim().toLowerCase()}`).digest('hex')
const windowOf = (limit: Limit, now: Date) => { const ms = limit.windowSeconds * 1000; return new Date(Math.floor(now.getTime() / ms) * ms).toISOString() }

/** Old windows are swept now and then, after the reply, never on a request's own time (speed 2·7, LOW L2). Outside a
 *  request (a script, a cron's own loop) it simply runs. A failure only leaves old rows for the next sweep. */
function sweepSometimes() {
  if (Math.random() >= 0.01) return
  const sweep = () => db().execute(sql`delete from rate_limits where window_start < now() - interval '1 day'`).then(() => {}, (err: unknown) => console.error('[rate-limit] sweep', errName(err)))
  try { after(sweep) } catch { void sweep() }
}

/** Whether `subject` is already past the limit, WITHOUT counting an attempt. `failClosed`: true when the counter cannot be read. */
export async function overLimit(limit: Limit, subject: string, now = new Date(), failClosed = false): Promise<boolean> {
  try {
    const rows = await db().execute<{ n: number }>(sql`select n from rate_limits where key = ${keyOf(limit, subject)} and window_start = ${windowOf(limit, now)}::timestamptz`)
    return (rows[0]?.n ?? 0) >= limit.max
  } catch (err) {
    console.error('[overLimit]', limit.action, errName(err))
    return failClosed
  }
}

/** Gives back one attempt counted by `withinLimit` in the same window (a refusal that was not the subject's doing, such
 *  as "busy, try again"). Never below zero; a failure only leaves the count as it was. */
export async function uncount(limit: Limit, subject: string, now = new Date()): Promise<void> {
  try {
    await db().execute(sql`update rate_limits set n = n - 1 where key = ${keyOf(limit, subject)} and window_start = ${windowOf(limit, now)}::timestamptz and n > 0`)
  } catch (err) {
    console.error('[uncount]', limit.action, errName(err))
  }
}

/** `uncount` for several buckets in one statement (each given back once, never below zero). */
export async function uncountAll(counts: Count[], now = new Date()): Promise<void> {
  if (!counts.length) return
  try {
    await db().execute(sql`update rate_limits set n = n - 1 where n > 0 and (key, window_start) in (${sql.join(counts.map((c) => sql`(${keyOf(c.limit, c.subject)}, ${windowOf(c.limit, now)}::timestamptz)`), sql`, `)})`)
  } catch (err) {
    console.error('[uncountAll]', counts.map((c) => c.limit.action).join(','), errName(err))
  }
}

/** Counts one attempt; true when it is within the limit. `failClosed`: refuse when the counter cannot be read (placing orders). */
export async function withinLimit(limit: Limit, subject: string, now = new Date(), failClosed = false): Promise<boolean> {
  try {
    const rows = await db().execute<{ n: number }>(sql`
      insert into rate_limits (key, window_start, n) values (${keyOf(limit, subject)}, ${windowOf(limit, now)}::timestamptz, 1)
      on conflict (key, window_start) do update set n = rate_limits.n + 1
      returning n`)
    sweepSometimes()
    return (rows[0]?.n ?? 0) <= limit.max
  } catch (err) {
    console.error('[withinLimit]', limit.action, errName(err))
    return !failClosed
  }
}

/** One bucket of `withinLimits`: counted only when every bucket at the indexes in `when` (earlier ones) was within. */
export type Count = { limit: Limit; subject: string; when?: number[] }

/**
 * Several buckets counted in ONE statement (speed 2·5: placing an order counted four, one round trip after another).
 * Each bucket is counted exactly as `withinLimit` counts it, and only when the buckets its `when` names were within, so a
 * try refused by one counts nothing that depends on it, as calls one after another stopping at the first refusal did.
 * Returns per bucket: true (within), false (over) or null (not counted: a bucket it depends on was over or not counted).
 * A database error answers every bucket `!failClosed`. No two buckets may share an action and subject.
 */
export async function withinLimits(counts: Count[], now = new Date(), failClosed = false): Promise<(boolean | null)[]> {
  if (!counts.length) return []
  const keys = counts.map((c) => keyOf(c.limit, c.subject))
  if (new Set(keys).size !== keys.length) throw new Error('withinLimits: a bucket twice')
  const cte = (i: number) => sql.raw(`c${i}`)
  const parts: SQL[] = counts.map((c, i) => {
    const deps = (c.when ?? []).map((j) => {
      if (!(j >= 0 && j < i)) throw new Error('withinLimits: `when` names an earlier bucket')
      return sql`(select n from ${cte(j)}) <= ${counts[j]!.limit.max}`
    })
    // Not counted when a bucket it depends on was over: that bucket's n is past its max, or null (not counted itself).
    return sql`${cte(i)} as (insert into rate_limits (key, window_start, n) select ${keys[i]}, ${windowOf(c.limit, now)}::timestamptz, 1${deps.length ? sql` where ${sql.join(deps, sql` and `)}` : sql``}
      on conflict (key, window_start) do update set n = rate_limits.n + 1 returning n)`
  })
  try {
    const [row] = await db().execute<Record<string, number | null>>(sql`with ${sql.join(parts, sql`, `)}
      select ${sql.join(counts.map((_, i) => sql`(select n from ${cte(i)}) as ${sql.raw(`n${i}`)}`), sql`, `)}`)
    sweepSometimes()
    return counts.map((c, i) => { const n = row?.[`n${i}`]; return n === null || n === undefined ? null : Number(n) <= c.limit.max })
  } catch (err) {
    console.error('[withinLimits]', counts.map((c) => c.limit.action).join(','), errName(err))
    return counts.map(() => !failClosed)
  }
}
