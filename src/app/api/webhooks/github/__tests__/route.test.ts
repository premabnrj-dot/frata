import { createHmac } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { deploymentStatusFixture } from '@/lib/sites/__tests__/deployment-status-fixture'
import { repositoryDispatchFixture } from '@/lib/sites/__tests__/repository-dispatch-fixture'

// The GitHub webhook route (V2a 1·8): cap, signature, event, owner, then the store definer as the runner's login; the
// row is filled in after(). Never the body or the signature in a log.
const SECRET = 'whsec-test-1'
/** Each query the route sent: its SQL text and its one parameter (the JSON it built). */
const calls: { text: string; param: string }[] = []
const afters: (() => unknown)[] = []
let storeAnswer: { code: string; event_id: string | null; tenant_id: string | null } = { code: 'stored', event_id: 'e1', tenant_id: 't1' }
let storeFails: Error | null = null
let secret = SECRET
class StudioCronDbMissing extends Error { override name = 'StudioCronDbMissing' }

vi.mock('@/lib/env', () => ({ get GITHUB_WEBHOOK_SECRET() { return secret } }))
vi.mock('@/lib/db/studio-cron', () => ({
  StudioCronDbMissing,
  cronDb: () => ({
    execute: async (q: { queryChunks: unknown[] }) => {
      if (storeFails) throw storeFails
      const text = q.queryChunks.map((c) => (typeof c === 'object' && c && 'value' in c ? (c as { value: string[] }).value.join('') : '?')).join('')
      calls.push({ text, param: q.queryChunks.find((c) => typeof c === 'string') as string })
      return [storeAnswer]
    },
  }),
}))
const seen: [string, string][] = []
vi.mock('@/lib/sites/deployment-events', () => ({ seeDeploymentEvent: async (t: string, e: string) => { seen.push([t, e]); return 'seen' } }))
// The gate (1·9) runs after the row is seen, for that store only.
const gated: { tenantId?: string; limit: number }[] = []
vi.mock('@/lib/sites/gate', () => ({ checkReadyPreviews: async (o: { tenantId?: string; limit: number }) => { gated.push(o); return 0 } }))
vi.mock('next/server', async (orig) => ({ ...(await orig<typeof import('next/server')>()), after: (f: () => unknown) => { afters.push(f) } }))

const { POST } = await import('../route')
const sign = (raw: string, s = SECRET) => 'sha256=' + createHmac('sha256', s).update(raw).digest('hex')
const post = (raw: string, headers: Record<string, string> = {}) => POST(new Request('https://frata.vercel.app/api/webhooks/github', {
  method: 'POST', body: raw, headers: { 'content-type': 'application/json', 'x-github-event': 'deployment_status', 'x-hub-signature-256': sign(raw), ...headers },
}))

describe('POST /api/webhooks/github', () => {
  beforeEach(() => {
    calls.length = 0; afters.length = 0; seen.length = 0; gated.length = 0; secret = SECRET; storeFails = null
    storeAnswer = { code: 'stored', event_id: 'e1', tenant_id: 't1' }
  })

  it('stores a signed deployment_status through the definer, trimmed, and fills its row after answering', async () => {
    const r = await post(JSON.stringify(deploymentStatusFixture()))
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ ok: true, code: 'stored' })
    expect(calls).toHaveLength(1)
    expect(calls[0]!.text).toContain('app_site_event_store(?::jsonb)')
    expect(seen).toEqual([])
    expect(gated).toEqual([])
    await Promise.all(afters.map((f) => f()))
    expect(seen).toEqual([['t1', 'e1']])
    expect(gated).toMatchObject([{ tenantId: 't1', limit: 1 }])
  })

  it('passes the definer only the fields it reads', async () => {
    await post(JSON.stringify(deploymentStatusFixture()))
    expect(JSON.parse(calls[0]!.param)).toEqual({
      repository: { id: 1001 }, installation: { id: 185265402 },
      deployment: { id: 3100000001, sha: 'c'.repeat(40), ref: 'studio/c9000000-0000-0000-0000-0000000000b1', environment: 'Preview', creator: { login: 'vercel[bot]' } },
      deployment_status: { id: 31000000001, state: 'success', environment_url: 'https://site-c9000000-git-studio-c9000000-team.vercel.app' },
    })
  })

  it('a redelivery or a refused delivery: 200 with our code, nothing processed', async () => {
    for (const code of ['duplicate', 'no_site', 'pinned_out', 'bad_payload']) {
      storeAnswer = { code, event_id: null, tenant_id: null }
      const r = await post(JSON.stringify(deploymentStatusFixture()))
      expect(r.status).toBe(200)
      expect((await r.json()).code).toBe(code)
    }
    expect(afters).toHaveLength(0)
  })

  it('refuses a bad signature, before anything is stored', async () => {
    const raw = JSON.stringify(deploymentStatusFixture())
    expect((await post(raw, { 'x-hub-signature-256': sign(raw, 'other') })).status).toBe(401)
    expect((await post(raw, { 'x-hub-signature-256': '' })).status).toBe(401)
    expect((await post(raw + ' ', { 'x-hub-signature-256': sign(raw) })).status).toBe(401)
    expect(calls).toHaveLength(0)
  })

  it('refuses every delivery while the secret is unset', async () => {
    secret = ''
    const raw = JSON.stringify(deploymentStatusFixture())
    expect((await post(raw, { 'x-hub-signature-256': sign(raw, '') })).status).toBe(503)
    expect(calls).toHaveLength(0)
  })

  it('caps the body while reading it, with or without a Content-Length', async () => {
    const big = JSON.stringify({ ...deploymentStatusFixture(), pad: 'x'.repeat(70_000) })
    expect((await post(big)).status).toBe(413)
    const chunks = [new TextEncoder().encode(big.slice(0, 40_000)), new TextEncoder().encode(big.slice(40_000))]
    const stream = new ReadableStream<Uint8Array>({ start(c) { for (const ch of chunks) c.enqueue(ch); c.close() } })
    const r = await POST(new Request('https://x.test/api/webhooks/github', { method: 'POST', body: stream, duplex: 'half', headers: { 'x-github-event': 'deployment_status', 'x-hub-signature-256': sign(big) } } as RequestInit))
    expect(r.status).toBe(413)
    expect(calls).toHaveLength(0)
  })

  it('answers another event (the App\'s ping) 200 and stores nothing', async () => {
    const raw = JSON.stringify({ zen: 'Keep it logically awesome.', hook_id: 1 })
    const r = await post(raw, { 'x-github-event': 'ping' })
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ ignored: true })
    expect(calls).toHaveLength(0)
  })

  it('ignores a repository outside FrrataGit and a body that is not JSON', async () => {
    expect(await (await post(JSON.stringify(deploymentStatusFixture({ owner: 'someone' })))).json()).toEqual({ ignored: true })
    expect((await post('{not json')).status).toBe(400)
    expect(calls).toHaveLength(0)
  })

  it('a store that fails: 500, and the log names the error only', async () => {
    const logs: string[] = []
    const spy = vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => { logs.push(a.map(String).join(' ')) })
    storeFails = Object.assign(new Error('insert into webhook_events … vercel[bot] 185265402'), { name: 'PostgresError' })
    const raw = JSON.stringify(deploymentStatusFixture())
    const r = await post(raw)
    expect(r.status).toBe(500)
    expect(logs.join('\n')).not.toMatch(/vercel\[bot\]|185265402|sha256=|studio\//)
    storeFails = new StudioCronDbMissing('unset')
    expect((await post(raw)).status).toBe(503)
    spy.mockRestore()
  })

  // V2a 1·8b: Vercel's repository_dispatch, the same door.
  it('stores a signed repository_dispatch through its own definer, trimmed, and fills its row after answering', async () => {
    const r = await post(JSON.stringify(repositoryDispatchFixture()), { 'x-github-event': 'repository_dispatch' })
    expect(await r.json()).toEqual({ ok: true, code: 'stored' })
    expect(calls).toHaveLength(1)
    expect(calls[0]!.text).toContain('app_site_dispatch_store(?::jsonb)')
    expect(calls[0]!.param).not.toMatch(/avatar|alias|exited|organization/)
    await Promise.all(afters.map((f) => f()))
    expect(seen).toEqual([['t1', 'e1']])
    expect(gated).toMatchObject([{ tenantId: 't1', limit: 1 }])
  })

  it('a dispatch: bad signature 401, another type or owner ignored, nothing stored', async () => {
    const raw = JSON.stringify(repositoryDispatchFixture())
    expect((await post(raw, { 'x-github-event': 'repository_dispatch', 'x-hub-signature-256': sign(raw, 'other') })).status).toBe(401)
    for (const body of [repositoryDispatchFixture({ type: 'vercel.deployment.promoted' }), repositoryDispatchFixture({ owner: 'someone' })]) {
      expect(await (await post(JSON.stringify(body), { 'x-github-event': 'repository_dispatch' })).json()).toEqual({ ignored: true })
    }
    // a deployment_status body sent as a dispatch is not a dispatch
    expect(await (await post(JSON.stringify(deploymentStatusFixture()), { 'x-github-event': 'repository_dispatch' })).json()).toEqual({ ignored: true })
    expect(calls).toHaveLength(0)
  })
})
