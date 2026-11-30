// A replay after the prune changes nothing (tenancy audit LOW, 2026-11-30): processed webhook events go after 30 days
// (app_prune_done, drizzle/0202), so their key no longer blocks a validly signed body sent again. Each provider refuses
// an event by a time it signed, well inside that window: Mux and SES at the signature, Razorpay and Meta here.
import { createHmac } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { EVENT_MAX_AGE_MS, PRUNE_WINDOW_MS, tooOld } from '@/domains/infra/replay'

const DAY = 86_400_000, now = Date.now(), s = (ms: number) => Math.floor(ms / 1000)

vi.mock('next/server', async (orig) => ({ ...(await orig<typeof import('next/server')>()), after: () => {} }))
const stored: unknown[] = []
vi.mock('@/lib/payments/keys', () => ({ webhookFor: async () => ({ tenantId: 't1', secret: 'whsec' }) }))
vi.mock('@/lib/orders/payment', () => ({ storeRazorpayEvent: vi.fn(async (_t: string, key: string) => { stored.push(key) }), processEvents: async () => 0 }))
vi.mock('@/lib/db/platform', () => ({ storeWhatsAppEvent: vi.fn(async (_by: string, _id: string, tail: string) => { stored.push(tail); return 't1' }) }))
vi.mock('@/lib/modules/hooks', () => ({ WHATSAPP_HANDLERS: [] }))
vi.mock('@/lib/modules/communication/connection', () => ({ closeConnection: async () => false, refreshHealth: async () => {}, SYSTEM_ACTOR: 'x' }))

beforeEach(() => { stored.length = 0 })

describe('the windows', () => {
  it('an event is refused long before its key can be pruned, and the SQL prunes at the same 30 days', () => {
    expect(EVENT_MAX_AGE_MS).toBeGreaterThanOrEqual(7 * DAY) // Meta retries for 7 days
    expect(EVENT_MAX_AGE_MS).toBeLessThan(PRUNE_WINDOW_MS)
    expect(PRUNE_WINDOW_MS).toBe(30 * DAY)
    const sqlText = readFileSync(new URL('../../../../drizzle/0202_outbox_prune.sql', import.meta.url), 'utf8')
    expect(sqlText).toContain("now() - interval '30 days'")
    expect(tooOld(s(now - 31 * DAY), now)).toBe(true)
    expect(tooOld(s(now - DAY), now)).toBe(false)
    expect(tooOld(undefined, now)).toBe(false); expect(tooOld('1794080000', now)).toBe(false)
  })
})

describe('Razorpay: a body past its retries is answered and never stored', () => {
  const post = async (createdAt: number) => {
    const raw = JSON.stringify({ entity: 'event', event: 'payment.captured', created_at: createdAt, payload: { payment: { entity: { id: 'pay_REPLAY1', order_id: 'order_X', status: 'captured', amount: 100 } } } })
    const sig = createHmac('sha256', 'whsec').update(raw).digest('hex')
    const { POST } = await import('@/app/api/webhooks/razorpay/[key]/route')
    return POST(new Request('http://x/api/webhooks/razorpay/k', { method: 'POST', body: raw, headers: { 'x-razorpay-signature': sig } }), { params: Promise.resolve({ key: 'k' }) })
  }
  it('31 days old: 200, nothing stored; today: stored', async () => {
    const old = await post(s(now - 31 * DAY))
    expect(old.status).toBe(200); expect(await old.json()).toEqual({ ignored: 'stale' }); expect(stored).toEqual([])
    expect((await post(s(now))).status).toBe(200); expect(stored).toEqual(['razorpay:payment.captured:pay_REPLAY1'])
  })
})

describe('Meta: an item past its retries is never stored', () => {
  const body = (time: number | undefined, ts: string) => ({ object: 'whatsapp_business_account', entry: [{ id: '100000000001', ...(time === undefined ? {} : { time }), changes: [
    { field: 'account_update', value: { event: 'PARTNER_REMOVED' } },
    { field: 'messages', value: { metadata: { phone_number_id: '200000000001' }, statuses: [{ id: 'wamid.REPLAY1', status: 'delivered', timestamp: ts }] } },
  ] }] })
  it('by the entry time, or a status\'s own when the entry has none', async () => {
    const { storeWebhook } = await import('@/lib/modules/communication/webhook')
    await storeWebhook(body(s(now - 31 * DAY), String(s(now))))
    expect(stored).toEqual([]) // the entry's time decides for both items
    await storeWebhook(body(undefined, String(s(now - 31 * DAY))))
    expect(stored.filter((t) => String(t).includes('status'))).toEqual([]) // the status's own time
    stored.length = 0
    await storeWebhook(body(s(now), String(s(now))))
    expect(stored).toHaveLength(2)
  })
  it('no time anywhere is no time, not 1970: the status is stored (e2e 46-messages)', async () => {
    const { storeWebhook } = await import('@/lib/modules/communication/webhook')
    await storeWebhook(body(undefined, ''))
    expect(stored.filter((t) => String(t).includes('status'))).toHaveLength(1)
  })
})

describe('Mux: the signature itself carries its time (5 minutes)', () => {
  it('a body signed 31 days ago is refused', async () => {
    const { verifyMuxSignature } = await import('@/lib/video/webhook')
    const raw = '{"type":"video.asset.ready"}', sign = (t: number) => `t=${t},v1=${createHmac('sha256', 'mux').update(`${t}.${raw}`).digest('hex')}`
    expect(verifyMuxSignature(raw, sign(s(now - 31 * DAY)), ['mux'], s(now))).toBe(false)
    expect(verifyMuxSignature(raw, sign(s(now)), ['mux'], s(now))).toBe(true)
  })
})

describe('SES: the SNS message carries its time (an hour)', () => {
  it('a notification 31 days old is refused before anything is fetched', async () => {
    const TOPIC = 'arn:aws:sns:ap-south-1:123456789012:frrata-ses'
    process.env.SES_SNS_TOPIC_ARN = TOPIC
    vi.resetModules()
    const { verifySns } = await import('@/lib/email/sns')
    const m = { Type: 'Notification', MessageId: 'm1', TopicArn: TOPIC, Message: '{}', Timestamp: new Date(now - 31 * DAY).toISOString(), SignatureVersion: '2', Signature: 'x',
      SigningCertURL: 'https://sns.ap-south-1.amazonaws.com/SimpleNotificationService-abc.pem' }
    expect(await verifySns(JSON.stringify(m), 'Notification', new Date(now))).toEqual({ ok: false, reason: 'stale' })
  })
})
