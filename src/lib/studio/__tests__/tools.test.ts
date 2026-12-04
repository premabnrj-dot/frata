// The tool runner's answers (plan docs/plans/2026-11-22-v3a-runtime.md R5; impact review of R5): an unknown tool or a
// bad input is refused unrun, a failure answers in our words (never the error's), an answer over the stored cap is
// refused, the person gone mid-call stays an `actor` refusal, a logo is cleaned and outline-only before it is proposed,
// tokens the store would refuse are refused, and preview_build answers each refusal in Studio's words (V2a 1·7).
import { describe, expect, it, vi } from 'vitest'
import { emptyRecord } from '@/domains/brand/record'
import { DEFAULT_PALETTE } from '@/domains/brand/defaults'
import { PREVIEW_ANSWERS, TOOL_ERRORS } from '@/domains/studio/tools'

const reads = { facts: async (): Promise<unknown> => ({ products: { active: 1, first: [] } }) }
vi.mock('@/lib/queries/builder', () => ({
  builderStoreFacts: vi.fn(async () => reads.facts()),
  builderBrand: vi.fn(async () => emptyRecord(DEFAULT_PALETTE)),
}))
vi.mock('@/lib/db/tenant', () => ({ withTenant: vi.fn() }))
vi.mock('@/lib/db/actor', () => ({ builderActor: vi.fn(() => ({ kind: 'builder', role: 'builder' })) }))
const { outcomeOf } = await import('../tools')
const { TurnUnbound } = await import('../as-turn')

const ctx = { turn: { tenantId: 't', sessionId: 's', turnId: 'u' }, reads: { kind: 'builder', role: 'builder' }, write: vi.fn(async (work: (tx: unknown, p: string) => Promise<unknown>) => work({}, 'p')) } as never
const SQUARE = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#111"/></svg>'

describe('the tool runner', () => {
  it('refuses an unknown tool and a bad input without running anything', async () => {
    expect(await outcomeOf(ctx, { name: 'orders_read', input: {} })).toEqual({ answer: { error: TOOL_ERRORS.input }, isError: true })
    expect(await outcomeOf(ctx, { name: 'store_facts', input: { tenant_id: 'x' } })).toEqual({ answer: { error: TOOL_ERRORS.input }, isError: true })
    expect(await outcomeOf(ctx, { name: 'logo_propose', input: { svg: 'x'.repeat(70_000) } })).toMatchObject({ isError: true })
  })
  it('answers a failure in our words, and an oversized answer as a failure', async () => {
    reads.facts = async () => { throw new Error('relation "orders" secret=abc') }
    const r = await outcomeOf(ctx, { name: 'store_facts', input: {} })
    expect(r).toEqual({ answer: { error: TOOL_ERRORS.failed }, isError: true })
    reads.facts = async () => ({ blob: 'x'.repeat(20_000) })
    expect(await outcomeOf(ctx, { name: 'store_facts', input: {} })).toEqual({ answer: { error: TOOL_ERRORS.failed }, isError: true })
    reads.facts = async () => { throw new TurnUnbound('gone') }
    await expect(outcomeOf(ctx, { name: 'store_facts', input: {} })).rejects.toBeInstanceOf(TurnUnbound) // asTurn answers `actor`
    reads.facts = async () => ({ products: { active: 1, first: [] } })
  })
  it('Studio\'s database setting broken: the agent is told what to say, and the log names the rule, never the value', async () => {
    const { DbUrlError } = await import('@/lib/db/url')
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    reads.facts = async () => { throw new DbUrlError('[db] DATABASE_URL_BUILDER must log in as frata_builder.<project-ref>, not another role') }
    expect(await outcomeOf(ctx, { name: 'store_facts', input: {} })).toEqual({ answer: { error: TOOL_ERRORS.setup }, isError: true })
    expect(TOOL_ERRORS.setup).toMatch(/word for word\. Studio can’t read your store yet\. Frrata is fixing it\./)
    expect(err).toHaveBeenCalledWith('[studio] tool', 'store_facts', 'DbUrlError', '[db] DATABASE_URL_BUILDER must log in as frata_builder.<project-ref>, not another role')
    reads.facts = async () => { throw new Error('postgresql://frata_builder.ref:secret@host/db') }
    await outcomeOf(ctx, { name: 'store_facts', input: {} })
    expect(err).toHaveBeenLastCalledWith('[studio] tool', 'store_facts', 'Error', '')
    err.mockRestore()
  })
  it('a logo: outlines proposed, text refused in the person’s words', async () => {
    const ok = await outcomeOf(ctx, { name: 'logo_propose', input: { svg: SQUARE } })
    expect(ok).toMatchObject({ isError: false, proposal: { kind: 'logo' } })
    expect(JSON.stringify(ok.proposal?.value)).toContain('<rect')
    const text = await outcomeOf(ctx, { name: 'logo_propose', input: { svg: SQUARE.replace('</svg>', '<text>Kesar</text></svg>') } })
    expect(text).toMatchObject({ isError: true })
    expect(text.proposal).toBeUndefined()
    const script = await outcomeOf(ctx, { name: 'logo_propose', input: { svg: SQUARE.replace('</svg>', '<script>alert(1)</script></svg>') } })
    expect(JSON.stringify(script)).not.toContain('<script')
  })
  it('tokens: unchanged or refused by the store’s own rules is no proposal; a good one is', async () => {
    expect(await outcomeOf(ctx, { name: 'tokens_propose', input: { radius: 8 } })).toMatchObject({ isError: true })
    const bad = await outcomeOf(ctx, { name: 'tokens_propose', input: { palette: { ink: '#FFFFFF', paper: '#FFFFFF' } } })
    expect(bad).toMatchObject({ isError: true })
    expect(bad.proposal).toBeUndefined()
    expect(await outcomeOf(ctx, { name: 'tokens_propose', input: { radius: 12 } })).toMatchObject({ isError: false, proposal: { kind: 'tokens', value: { radius: 12 } } })
  })
  it('preview_build with an input is refused unrun', async () => {
    expect(await outcomeOf(ctx, { name: 'preview_build', input: { branch: 'main' } })).toEqual({ answer: { error: TOOL_ERRORS.input }, isError: true })
  })
})

describe('preview_build (V2a 1·7): the definers in the turn’s bound write, the archive outside it, the row with the request', () => {
  type O = { create?: string; registered?: boolean; runtime?: string | null; archive?: 'ready' | 'missing' | 'too_large'; request?: string | { code: string }; last?: { at: string; failed_code: string | null } }
  const refusal = (code: string) => Object.assign(new Error('definer'), { cause: { code: 'P0001', message: code } })
  function setup(o: O) {
    const seen: string[] = []
    const tx: Record<string, unknown> = {
      transaction: async (fn: (t: unknown) => Promise<unknown>) => fn(tx),
      execute: async (q: { queryChunks: unknown[] }) => {
        const text = JSON.stringify(q.queryChunks)
        if (text.includes('app_site_create')) { seen.push('create'); if (o.create) throw refusal(o.create); return [{ id: 'site-1' }] }
        if (text.includes('repository_id is not null')) return [{ registered: o.registered ?? true }]
        if (text.includes('from site_deployments d')) return o.last ? [o.last] : []
        if (text.includes('app_site_request')) { seen.push('request'); if (typeof o.request === 'object') throw refusal(o.request.code); return [{ id: o.request ?? 'dep-1' }] }
        throw new Error('unexpected statement')
      },
      select: () => ({ from: () => ({ where: async () => [{ runtimeId: o.runtime === undefined ? 'sesn_1' : o.runtime }] }) }),
    }
    const writes = { n: 0 }
    const c = { ...(ctx as object), write: async (work: (t: unknown, p: string) => Promise<unknown>) => { writes.n++; return work(tx, 'p') } } as never
    const hosting = { archiveReady: vi.fn(async () => o.archive ?? 'ready'), queueBuild: vi.fn(async () => {}), kick: vi.fn(), latest: async () => null }
    return { c, hosting, seen, writes }
  }
  const run = async (o: O) => { const s = setup(o); const { previewBuild } = await import('../tools/preview-build'); return { ...s, out: await previewBuild(s.c, s.hosting) } }

  it('a registered site with the archive: the request and its outbox row in one write, then the drain is kicked', async () => {
    const r = await run({})
    expect(r.out).toEqual({ answer: { building: true, note: PREVIEW_ANSWERS.queued }, isError: false })
    expect(r.seen).toEqual(['create', 'request'])
    expect(r.writes.n).toBe(2)
    expect(r.hosting.queueBuild).toHaveBeenCalledWith(expect.anything(), 't', 'dep-1')
    expect(r.hosting.kick).toHaveBeenCalledOnce()
  })
  it('a store whose site exists already is fine; one not registered yet answers "not set up" and requests nothing', async () => {
    expect((await run({ create: 'site_exists' })).out.isError).toBe(false)
    const r = await run({ registered: false })
    expect(r.out).toEqual({ answer: { error: PREVIEW_ANSWERS.notReady }, isError: true })
    expect(r.seen).toEqual(['create'])
    expect(r.hosting.archiveReady).not.toHaveBeenCalled()
  })
  it('no archive, or one over the cap: the agent is told its next step, nothing is requested', async () => {
    for (const [archive, words] of [['missing', PREVIEW_ANSWERS.noArchive], ['too_large', PREVIEW_ANSWERS.tooLarge]] as const) {
      const r = await run({ archive })
      expect(r.out).toEqual({ answer: { error: words }, isError: true })
      expect(r.seen).toEqual(['create'])
      expect(r.hosting.queueBuild).not.toHaveBeenCalled()
    }
  })
  it('the archive must be newer than the site’s last build request; none before, any archive counts (Studio pilot 2026-12-04)', async () => {
    expect((await run({})).hosting.archiveReady).toHaveBeenCalledWith('sesn_1', null)
    const at = '2026-12-04T11:14:46.000Z'
    const r = await run({ last: { at, failed_code: null } })
    expect(r.hosting.archiveReady).toHaveBeenCalledWith('sesn_1', new Date(at))
    expect(r.out.isError).toBe(false)
  })
  it('no newer archive after the last build pushed nothing: the agent is told why, for the person, and to write it again', async () => {
    const at = '2026-12-04T11:14:46.000Z'
    for (const [code, why] of [['no_changes', 'Nothing changed since the last preview.'], ['path_policy', 'A change touched files Studio can’t change.'], ['build_error', 'We couldn’t build this version. Your last preview is still up.']] as const) {
      const r = await run({ archive: 'missing', last: { at, failed_code: code } })
      expect(r.out).toEqual({ answer: { error: PREVIEW_ANSWERS.stopped(why) }, isError: true })
      expect((r.out.answer as { error: string }).error).toContain(`“${why}”`)
      expect(r.seen).toEqual(['create'])
    }
    // A code with no plain reason (stale): the plain next step.
    expect((await run({ archive: 'missing', last: { at, failed_code: 'stale' } })).out).toEqual({ answer: { error: PREVIEW_ANSWERS.noArchive }, isError: true })
  })
  it('the database’s refusals in Studio’s words; no row queued, no drain', async () => {
    for (const [o, words] of [
      [{ create: 'not_allowed' }, PREVIEW_ANSWERS.builder], [{ request: { code: 'busy' } }, PREVIEW_ANSWERS.busy],
      [{ request: { code: 'daily_cap' } }, PREVIEW_ANSWERS.dailyCap], [{ request: { code: 'not_registered' } }, PREVIEW_ANSWERS.notReady],
      [{ request: { code: 'wrong_team' } }, PREVIEW_ANSWERS.notReady], [{ request: { code: 'no_turn' } }, TOOL_ERRORS.window], [{ create: 'no_team' }, PREVIEW_ANSWERS.notReady],
    ] as [O, string][]) {
      const r = await run(o)
      expect(r.out, JSON.stringify(o)).toEqual({ answer: { error: words }, isError: true })
      expect(r.hosting.queueBuild).not.toHaveBeenCalled()
      expect(r.hosting.kick).not.toHaveBeenCalled()
    }
  })
  it('every code routes to one answer (0·2): the seven not-ready codes, the lost turn, and anything else as a failure', async () => {
    for (const code of ['no_site', 'no_team', 'not_registered', 'wrong_team', 'console_taken', 'console_partner', 'console_site']) {
      expect((await run({ request: { code } })).out, code).toEqual({ answer: { error: PREVIEW_ANSWERS.notReady }, isError: true })
    }
    for (const code of ['no_turn', 'not_found', 'not_bound']) expect((await run({ request: { code } })).out, code).toEqual({ answer: { error: TOOL_ERRORS.window }, isError: true })
    expect((await run({ request: { code: 'something_new' } })).out).toEqual({ answer: { error: TOOL_ERRORS.failed }, isError: true })
    // A store with no runtime session id cannot have an archive: failed, nothing requested.
    const r = await run({ runtime: null })
    expect(r.out).toEqual({ answer: { error: TOOL_ERRORS.failed }, isError: true })
    expect(r.hosting.queueBuild).not.toHaveBeenCalled()
  })
  it('the words follow Studio’s refusal pattern: what was not done first; no please, sorry or "!"', () => {
    for (const [k, a] of Object.entries(PREVIEW_ANSWERS)) {
      const w = typeof a === 'function' ? a('Nothing changed since the last preview.') : a
      if (k !== 'queued') expect(w, k).toMatch(/^Nothing was built\. /)
      expect(w, k).not.toMatch(/please|sorry|!/i)
    }
  })
})

describe('sitesHosting.archiveReady (Studio pilot 2026-12-04): only an archive newer than the last build counts', () => {
  const hostingOf = async (looks: (true | null | 'too_large')[]) => {
    const seen: (Date | null | undefined)[] = []
    let i = 0
    const rt = { outputFile: vi.fn(async (_id: string, _n: string, _m: number, peek?: boolean, after?: Date | null) => { expect(peek).toBe(true); seen.push(after); return looks[Math.min(i++, looks.length - 1)]! }) }
    const { sitesHosting, ARCHIVE_LOOKS } = await import('../hosting')
    return { h: sitesHosting(rt as never, 0), rt, seen, ARCHIVE_LOOKS }
  }
  const after = new Date('2026-12-04T11:14:46.000Z')
  it('stale (listed as none newer) then fresh: ready, the last build’s time passed on every look', async () => {
    const x = await hostingOf([null, null, true])
    expect(await x.h.archiveReady('sesn_1', after)).toBe('ready')
    expect(x.rt.outputFile).toHaveBeenCalledTimes(3)
    expect(x.seen).toEqual([after, after, after])
  })
  it('only stale for every look (about 8 s at 2 s apart): missing', async () => {
    const x = await hostingOf([null])
    expect(await x.h.archiveReady('sesn_1', after)).toBe('missing')
    expect(x.rt.outputFile).toHaveBeenCalledTimes(x.ARCHIVE_LOOKS)
    expect((x.ARCHIVE_LOOKS - 1) * 2_000).toBeLessThanOrEqual(8_000)
  })
  it('the first build ever: any archive counts', async () => {
    const x = await hostingOf([true])
    expect(await x.h.archiveReady('sesn_1', null)).toBe('ready')
    expect(x.seen).toEqual([null])
  })
  it('over the cap: too_large at once', async () => {
    const x = await hostingOf(['too_large'])
    expect(await x.h.archiveReady('sesn_1', after)).toBe('too_large')
  })
})
