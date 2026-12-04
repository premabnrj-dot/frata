import { describe, expect, it } from 'vitest'
import { judge, type GateInput } from '../gate'
import { checkRows, previewCardOf, previewLink, rowChip, saidFor, stopReason, type PreviewRow } from '../preview'
import { SITES_TEAM_SLUG, previewOrigin } from '../team'

const SITE = '1a2b3c4d-0000-4000-8000-000000000001'
const row = (o: Partial<PreviewRow> & { state: PreviewRow['state'] }): PreviewRow => ({
  id: 'r', version: 1, when: 'Today, 3:30 pm', url: null, checksPassed: null, ...o,
})
const URL_OK = `https://site-1a2b3c4d-git-studio-x-${SITES_TEAM_SLUG}.vercel.app`

describe('previewLink: the site’s own preview origin only (the gate’s rule, one slug)', () => {
  it('opens this site’s host', () => expect(previewLink(URL_OK, SITE)).toBe(URL_OK))
  it.each([
    null, '', `http://site-1a2b3c4d-x-${SITES_TEAM_SLUG}.vercel.app`, 'https://evil.vercel.app', `https://site-1a2b3c4d-x-${SITES_TEAM_SLUG}.vercel.app.evil.com`,
    `https://site-ffff0000-x-${SITES_TEAM_SLUG}.vercel.app`, // another site's project on the same team (security LOW-3)
    `https://other-store-${SITES_TEAM_SLUG}.vercel.app`, `https://a@site-1a2b3c4d-x-${SITES_TEAM_SLUG}.vercel.app`,
    `https://site-1a2b3c4d-x-${SITES_TEAM_SLUG}.vercel.app:8443`, `${URL_OK}/x`, `https://${SITES_TEAM_SLUG}.vercel.app`, 'javascript:alert(1)',
  ])('refuses %s', (u) => expect(previewLink(u as string | null, SITE)).toBeNull())
  it('is previewOrigin', () => expect(previewLink(URL_OK, SITE)).toBe(previewOrigin(URL_OK, SITE)))
})

describe('previewCardOf: every state', () => {
  const card = (rows: PreviewRow[], checks?: unknown, registered: boolean | null = true) => previewCardOf({ siteId: SITE, registered, rows, checks })
  it('registered with nothing built: nothing', () => expect(card([]).state).toBe('none'))
  it('not registered', () => expect(card([], undefined, false).state).toBe('not_set_up'))
  it('a Builder’s read (registered unknown) with nothing: nothing', () => expect(card([], undefined, null).state).toBe('none'))
  it('requested is queued, then building; both said as building', () => {
    expect(card([row({ state: 'requested' })])).toMatchObject({ state: 'queued', said: 'Building the preview' })
    expect(card([row({ state: 'building' })])).toMatchObject({ state: 'building', said: 'Building the preview' })
  })
  it('ready carries its number and link, and says so', () => {
    expect(card([row({ id: 'a', state: 'ready', version: 7, url: URL_OK, checksPassed: true })]))
      .toMatchObject({ state: 'ready', said: 'Preview ready', shown: { id: 'a', version: 7, link: URL_OK, checksPassed: true } })
  })
  it('ready on another site’s host has no link', () => {
    expect(card([row({ state: 'ready', url: `https://site-ffff0000-x-${SITES_TEAM_SLUG}.vercel.app` })]).shown?.link).toBeNull()
  })
  it('a failed build keeps the last ready preview, its number the older one', () => {
    const c = card([row({ id: 'n', version: 8, state: 'failed' }), row({ id: 'o', version: 7, state: 'ready', url: URL_OK })])
    expect(c).toMatchObject({ state: 'failed', said: 'We couldn’t build the preview.', shown: { id: 'o', version: 7, link: URL_OK } })
  })
  it('a failed build carries why it stopped, in words (Studio pilot 2026-12-04); the browser never gets the code', () => {
    expect(card([row({ state: 'failed', failedCode: 'no_changes' })])).toMatchObject({ state: 'failed', reason: 'Nothing changed since the last preview.' })
    expect(card([row({ state: 'failed', failedCode: 'no_archive' })]).reason).toBe('The site wasn’t packaged in time. Build again.')
    expect(card([row({ state: 'failed', failedCode: 'path_policy' })]).reason).toBe('A change touched files Studio can’t change.')
    for (const code of ['build_failure', 'build_error']) expect(card([row({ state: 'failed', failedCode: code })]).reason).toBe('We couldn’t build this version.')
    expect(card([row({ state: 'failed', failedCode: 'github_refused' })]).reason).toBeNull()
    expect(card([row({ state: 'failed' })]).reason).toBeNull()
    // Only the newest row's, and only when it failed.
    expect(card([row({ state: 'building' }), row({ state: 'failed', failedCode: 'no_changes' })]).reason).toBeNull()
    expect(JSON.stringify(card([row({ state: 'failed', failedCode: 'path_policy' })]))).not.toContain('path_policy')
  })
  it('a stale build says nothing was heard, keeps the shown preview, and carries no reason (0·2, 1·1)', () => {
    const c = card([row({ id: 'n', version: 8, state: 'stale', failedCode: 'stale' }), row({ id: 'o', version: 7, state: 'ready', url: URL_OK })])
    expect(c).toMatchObject({ state: 'stale', said: 'We didn’t hear back from this build.', reason: null, shown: { id: 'o', version: 7 } })
    expect(card([row({ state: 'canceled' })])).toMatchObject({ state: 'canceled', said: 'The build stopped before it finished.', reason: null })
  })
  it('stopReason: the four plain reasons; anything else none', () => {
    expect([stopReason('no_changes'), stopReason('no_archive'), stopReason('path_policy'), stopReason('build_error')].every(Boolean)).toBe(true)
    for (const c of [null, undefined, 'stale', 'archive_bad', 'build_config', 'x']) expect(stopReason(c)).toBeNull()
  })
  it('failed, stale and canceled with nothing ready show no preview', () => {
    for (const s of ['failed', 'stale', 'canceled'] as const) expect(card([row({ state: s })])).toMatchObject({ state: s, shown: null })
  })
  it('newest building shows the older ready one', () => {
    expect(card([row({ state: 'building', version: 2 }), row({ state: 'ready', version: 1, url: URL_OK })])).toMatchObject({ state: 'building', shown: { version: 1, link: URL_OK } })
  })
  it('the verdict becomes rows and a count; unchecked or unread, none', () => {
    const v = judge(failingInput()).checks
    const c = card([row({ state: 'ready', url: URL_OK, checksPassed: false })], v)
    expect(c.toFix).toBe(c.checks!.filter((x) => !x.ok).length)
    expect(c.toFix).toBeGreaterThan(0)
    expect(card([row({ state: 'ready', url: URL_OK, checksPassed: null })], v)).toMatchObject({ checks: null, toFix: 0 })
    expect(card([row({ state: 'ready', url: URL_OK, checksPassed: false })], undefined)).toMatchObject({ checks: null, toFix: 0 })
  })
})

/** Home without noindex, a product over budget and a foreign script, a cost field and robots allowing all. */
function failingInput(): GateInput {
  const page = (body: string) => ({ kind: 'answer' as const, status: 200, html: true, body })
  return {
    home: page('<a href="/products/kurta">k</a> cogs'),
    product: { path: '/products/kurta', got: page('<meta name="robots" content="noindex">') },
    collection: null,
    robots: { kind: 'answer', status: 200, html: false, body: 'User-agent: *\nAllow: /\n' },
    foreignScripts: 2,
    scripts: { page: 'product', found: 1, read: [{ gzBytes: 130 * 1024, body: 'x' }], unread: 0 },
  }
}

describe('checkRows: the gate’s verdict in our words, never the site’s', () => {
  it('one row a check, failures first, numbers kept, no code or path', () => {
    const rows = checkRows(judge(failingInput()).checks)!
    expect(rows.map((r) => [r.name, r.ok])).toEqual([
      ['Phone speed', false], ['Scripts from this site only', false], ['No cost fields', false], ['Hidden from search', false],
      ['Pages open', true], ['Links to a product and a collection', true], ['No store keys', true],
    ])
    expect(rows[0]!.line).toBe('130 kB first load. The limit is 120 kB.')
    expect(rows[1]!.line).toBe('2 from elsewhere')
    expect(rows[2]!.line).toBe('Found on Home')
    expect(rows[3]!.line).toBe('Shown on Home, robots.txt')
    expect(rows.find((r) => r.name === 'Pages open')!.line).toBe('passes')
    const text = JSON.stringify(rows)
    expect(text).not.toMatch(/kurta|\/products|no_cost|first_load|robots_blocks/)
  })
  it('a page that did not open names the page and its answer', () => {
    const v = judge({ ...failingInput(), home: { kind: 'answer', status: 404, html: true, body: null }, product: null })
    expect(checkRows(v.checks)!.find((r) => r.name === 'Pages open')).toEqual({ ok: false, name: 'Pages open', line: 'Home · 404' })
  })
  it('a page that asks for a sign-in (401 or 403, protection on) says so in words, never its number', () => {
    for (const status of [401, 403]) {
      const v = judge({ ...failingInput(), home: { kind: 'answer', status, html: true, body: null }, product: null, collection: null,
        robots: { kind: 'answer', status, html: true, body: null }, scripts: null })
      const rows = checkRows(v.checks)!
      expect(rows[0]).toEqual({ ok: false, name: 'Pages open', line: 'Home · asks for a sign-in, robots.txt · asks for a sign-in' })
      expect(JSON.stringify(rows)).not.toMatch(/40[13]|Vercel|deployment|bypass|protection/i)
    }
  })
  it('the starter’s passing verdict: every row passes', () => {
    const ok = { kind: 'answer' as const, status: 200, html: true, body: '<meta name="robots" content="noindex">' }
    const v = judge({ home: { ...ok, body: ok.body + '<a href="/products/a">a</a>' }, product: { path: '/products/a', got: ok }, collection: null,
      robots: { kind: 'answer', status: 200, html: false, body: 'User-agent: *\nDisallow: /\n' }, foreignScripts: 0,
      scripts: { page: 'product', found: 1, read: [{ gzBytes: 40 * 1024, body: 'x' }], unread: 0 } })
    expect(v.passed).toBe(true)
    expect(checkRows(v.checks)!.every((r) => r.ok)).toBe(true)
  })
  it.each([
    null, {}, { v: 2, items: [] }, { v: 1, items: [{ id: 'other', page: 'home', ok: true }] }, { v: 1, items: [{ id: 'host', page: 'home', ok: true, note: '<b>x</b>' }] },
    { v: 1, items: [{ id: 'answers', page: 'home', ok: false, status: 'x' }] }, { v: 1, items: [] }, { home: 'SECRETVERDICT' },
  ])('refuses a verdict it can’t read: %j', (v) => expect(checkRows(v)).toBeNull())
  it('the host refusal reads as the address', () => {
    expect(checkRows({ v: 1, items: [{ id: 'host', page: 'home', ok: false }] })).toEqual([{ ok: false, name: 'Preview address', line: 'Not this site’s address' }])
  })
})

describe('Versions rows and what is said', () => {
  it('the shown build wears Preview; unfinished builds say how they ended; a building one is grey', () => {
    expect(rowChip({ id: 'a', state: 'ready' }, 'a')).toEqual({ tone: 'ok', words: 'Preview' })
    // The Studio screen (mockup 2026-12-02 Versions): an earlier ready build says Earlier; a build running, Building in the working blue.
    expect(rowChip({ id: 'b', state: 'ready' }, 'a')).toEqual({ tone: 'neutral', words: 'Earlier' })
    expect(rowChip({ id: 'b', state: 'building' }, 'a')).toEqual({ tone: 'info', words: 'Building' })
    expect(rowChip({ id: 'b', state: 'requested' }, null)).toEqual({ tone: 'info', words: 'Building' })
    expect(rowChip({ id: 'b', state: 'stale' }, null)).toEqual({ tone: 'warn', words: 'Taking too long' })
    expect(rowChip({ id: 'b', state: 'failed' }, null)).toEqual({ tone: 'danger', words: 'Build failed' })
    expect(rowChip({ id: 'b', state: 'superseded' }, null)).toBeNull()
  })
  it('none and not set up say nothing', () => { expect(saidFor('none')).toBeNull(); expect(saidFor('not_set_up')).toBeNull() })
})
