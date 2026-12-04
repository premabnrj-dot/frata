import { describe, expect, it } from 'vitest'
import { PREVIEW_BASE, bandOf, framesSite, frameSrc, noticeOf, pagesOf, panelName, screenLayout, shouldPulse, tabFor, topRow, versionTag } from '../screen'
import { SITES_TEAM_SLUG } from '@/domains/sites/team'
import { askedBuild, progressOf, repliedSince, type ProgressInput } from '../steps'
import { PREVIEW_WORDS } from '../preview-words'
import { WORK_WORDS } from '../words'

const card = (state: ProgressInput['card']['state'], checksPassed: boolean | null = null, toFix = 0) =>
  ({ state, toFix, shown: state === 'none' || state === 'not_set_up' ? null : { id: 'd7', version: 7, checksPassed } })
const words = (p: ReturnType<typeof progressOf>) => p?.cells.map((c) => `${c.words}:${c.state}`)

describe('progressOf — the five steps (mockup states)', () => {
  it('thinking, then writing once the agent replied', () => {
    expect(words(progressOf({ turn: 'running', replied: false, built: false, card: card('none') })))
      .toEqual(['Thinking:now', 'Writing:next', 'Building:next', 'Checking:next', 'Ready:next'])
    const w = progressOf({ turn: 'sending', replied: true, built: true, card: card('ready', true) })
    expect(w?.at).toBe(1); expect(w?.label).toBe('Writing')
  })
  it('building while the build is queued or running, checking while the verdict is out', () => {
    expect(progressOf({ turn: 'done', replied: true, built: true, card: card('queued') })?.label).toBe('Building')
    expect(words(progressOf({ turn: 'done', replied: true, built: true, card: card('building') }))?.slice(0, 3)).toEqual(['Thinking:done', 'Writing:done', 'Building:now'])
    expect(progressOf({ turn: 'done', replied: true, built: true, card: card('ready', null) })?.label).toBe('Checking')
  })
  it('ready, ready with checks to fix, and a failed build', () => {
    expect(words(progressOf({ turn: 'done', replied: true, built: true, card: card('ready', true) }))?.at(-1)).toBe('Ready:ok')
    const fix = progressOf({ turn: 'done', replied: true, built: true, card: card('ready', false, 1) })
    expect(fix?.cells.at(-1)).toEqual({ words: '1 to fix', state: 'fix' }); expect(fix?.label).toBe('Ready. 1 check to fix')
    expect(progressOf({ turn: 'done', replied: true, built: true, card: card('ready', false, 0) })?.cells.at(-1)?.words).toBe('To fix')
    for (const s of ['failed', 'stale', 'canceled'] as const) {
      const bad = progressOf({ turn: 'done', replied: true, built: true, card: card(s) })
      expect(words(bad)).toEqual(['Thinking:done', 'Writing:done', 'Failed:bad', 'Checking:next', 'Ready:next']); expect(bad?.label).toBe('Build failed')
    }
  })
  it('no steps: no turn, a limit, a failure, or a finished request that asked for no build', () => {
    for (const turn of [null, 'paused', 'failed'] as const) expect(progressOf({ turn, replied: true, built: true, card: card('building') })).toBeNull()
    expect(progressOf({ turn: 'done', replied: true, built: false, card: card('building') })).toBeNull()
    expect(progressOf({ turn: 'done', replied: true, built: true, card: card('none') })).toBeNull()
  })
  it('reads the build ask from the work lines, and a reply after the last message', () => {
    expect(askedBuild([{ words: WORK_WORDS.store_facts.done }, { words: WORK_WORDS.preview_build.running }])).toBe(true)
    expect(askedBuild([{ words: WORK_WORDS.tokens_propose.done }])).toBe(false)
    expect(askedBuild([])).toBe(false)
    expect(repliedSince([{ kind: 'person', seq: 1 }, { kind: 'agent', seq: 2 }, { kind: 'person', seq: 3 }])).toBe(false)
    expect(repliedSince([{ kind: 'person', seq: 3 }, { kind: 'card', seq: 4 }])).toBe(true)
  })
})

describe('the panel button: its mark, one pulse an event, the tab it opens', () => {
  const ready = (passed: boolean | null, toFix = 0) => ({ state: 'ready' as const, toFix, shown: { id: 'd8', checksPassed: passed } })
  it('a count for checks to fix, a dot for a build that did not finish, nothing otherwise', () => {
    expect(noticeOf(ready(false, 1), 'd8')).toEqual({ kind: 'fix', id: 'fix:d8', count: 1 })
    expect(noticeOf({ state: 'failed', toFix: 0, shown: { id: 'd7', checksPassed: true } }, 'd8')).toEqual({ kind: 'fail', id: 'fail:d8' })
    expect(noticeOf(ready(true), 'd8')).toBeNull()
    expect(noticeOf(ready(null), 'd8')).toBeNull()
    expect(noticeOf({ state: 'building', toFix: 1, shown: { id: 'd7', checksPassed: false } }, 'd8')).toBeNull()
  })
  it('pulses once for each event: never for one already seen in this session (a reload), never with nothing', () => {
    const n = noticeOf(ready(false, 1), 'd8')
    expect(shouldPulse(n, null)).toBe(true)
    expect(shouldPulse(n, 'fix:d8')).toBe(false)
    expect(shouldPulse(n, 'fail:d7')).toBe(true)
    expect(shouldPulse(null, null)).toBe(false)
  })
  it('opens the tab that needs the person, else the last one', () => {
    expect(tabFor({ kind: 'fix', id: 'x', count: 1 }, 'design')).toBe('checks')
    expect(tabFor({ kind: 'fail', id: 'x' }, 'design')).toBe('versions')
    expect(tabFor(null, 'versions')).toBe('versions')
  })
  it('names what needs the person', () => {
    expect(panelName(false, { kind: 'fix', id: 'x', count: 1 })).toBe('Show Design, Checks and Versions. 1 check to fix')
    expect(panelName(false, { kind: 'fail', id: 'x' })).toBe('Show Design, Checks and Versions. Build failed')
    expect(panelName(true, null)).toBe('Hide Design, Checks and Versions')
  })
})

describe('the version tag', () => {
  it('says the preview card’s own words (kept out of the first load as literals)', () => {
    expect(versionTag({ state: 'building', shown: null }, 3)?.words.startsWith(PREVIEW_WORDS.building)).toBe(true)
    expect(versionTag({ state: 'not_set_up', shown: null }, null)?.words).toBe(PREVIEW_WORDS.notSetUp)
  })
  it('Building v8 while building, the shown version otherwise', () => {
    expect(versionTag({ state: 'building', shown: { version: 7 } }, 8)).toEqual({ words: 'Building v8', working: true })
    expect(versionTag({ state: 'queued', shown: null }, 1)).toEqual({ words: 'Building v1', working: true })
    expect(versionTag({ state: 'failed', shown: { version: 7 } }, 8)).toEqual({ words: 'v7', working: false })
    expect(versionTag({ state: 'not_set_up', shown: null }, null)).toEqual({ words: 'Not set up yet', working: false })
    expect(versionTag({ state: 'none', shown: null }, null)).toBeNull()
  })
})

describe('the top row by width (mockup § The top row as the window narrows)', () => {
  it('bands at 768, 1024 and 1180', () => {
    expect([390, 767, 768, 1023, 1024, 1179, 1180, 1440].map(bandOf)).toEqual(['phone', 'phone', 'narrow', 'narrow', 'mid', 'mid', 'wide', 'wide'])
  })
  it('1180 and wider: everything in the row; ⋯ holds Hide chat, Preview only, Keys', () => {
    expect(topRow('wide')).toEqual({ row: ['back', 'store', 'pages', 'version', 'device', 'open', 'panel', 'more'], more: ['hideChat', 'previewOnly', 'keys'], panelOver: false, pagesOverPreview: false })
  })
  it('1024 to 1179: Phone or Computer and the new tab move into ⋯; 768 to 1023 the same, the panel over the preview', () => {
    expect(topRow('mid').row).not.toContain('device'); expect(topRow('mid').more).toEqual(['hideChat', 'previewOnly', 'keys', 'device', 'open'])
    expect(topRow('narrow')).toEqual({ ...topRow('mid'), panelOver: true })
  })
  it('under 768: no ⋯, pages over the preview', () => {
    expect(topRow('phone')).toEqual({ row: ['back', 'store', 'version', 'open', 'panel'], more: [], panelOver: false, pagesOverPreview: true })
  })
})

describe('what the preview frame loads (owner 2026-12-04, Link today, own address later)', () => {
  const LINK = `https://site-abc12345-k3j9x2m1q-${SITES_TEAM_SLUG}.vercel.app`
  it('a ready preview: its own origin plus the picked path', () => {
    expect(frameSrc(LINK, '/')).toBe(`${LINK}/`)
    expect(frameSrc(LINK, '/products/kurta-blue')).toBe(`${LINK}/products/kurta-blue`)
    expect(frameSrc(LINK, '/collections/new?sort=price')).toBe(`${LINK}/collections/new?sort=price`)
    expect(framesSite(LINK)).toBe(true)
  })
  it('no ready preview, or a link that isn\'t a site preview\'s origin: the old store preview', () => {
    for (const bad of [null, undefined, '', 'https://evil.example', `https://site-abc12345-k3j9x2m1q-otherteam.vercel.app`, `${LINK}/`, `${LINK}.evil.example`,
      `http://site-abc12345-k3j9x2m1q-${SITES_TEAM_SLUG}.vercel.app`, `https://site-ABC12345-k3j9x2m1q-${SITES_TEAM_SLUG}.vercel.app`, `https://user@${LINK.slice(8)}`]) {
      expect(frameSrc(bad, '/'), String(bad)).toBe(PREVIEW_BASE)
      expect(frameSrc(bad, '/products/a'), String(bad)).toBe(`${PREVIEW_BASE}/products/a`)
      expect(framesSite(bad)).toBe(false)
    }
  })
  it('a path that could leave the origin reads as Home', () => {
    for (const p of ['//evil.example/x', '/\\evil.example', 'https://evil.example/', 'products', '/a b', '/x#y']) {
      expect(frameSrc(LINK, p), p).toBe(`${LINK}/`)
      expect(frameSrc(null, p), p).toBe(PREVIEW_BASE)
    }
  })
})

describe('the website’s pages from the preview’s own links', () => {
  const B = '/console/studio-preview'
  it('Home first, each path once, the first four as tabs and the rest in the menu', () => {
    const links = [
      { href: B, text: 'Kesar' }, { href: `${B}/collections/all`, text: 'Shop all' }, { href: `${B}/collections/kurtas`, text: ' Kurtas\n' },
      { href: `${B}/collections/all`, text: 'Shop all' }, { href: `${B}/pages/size-help?x=1`, text: 'Size help' }, { href: `${B}/pages/about`, text: 'About' },
      { href: '/console/orders', text: 'Orders' }, { href: `${B}/bag`, text: 'Bag' }, { href: `${B}/search`, text: 'Search' },
    ]
    const { tabs, rest } = pagesOf(links, B)
    expect(tabs).toEqual([{ path: '/', label: 'Home' }, { path: '/collections/all', label: 'Shop all' }, { path: '/collections/kurtas', label: 'Kurtas' }, { path: '/pages/size-help', label: 'Size help' }])
    expect(rest).toEqual([{ path: '/pages/about', label: 'About' }])
  })
  it('no links: Home alone', () => expect(pagesOf([], B)).toEqual({ tabs: [{ path: '/', label: 'Home' }], rest: [] }))
})

describe('screenLayout — widths kept, the panel closed at every visit', () => {
  it('draws 340 and 340 with nothing stored, and the panel closed', () => {
    expect(screenLayout(null)).toEqual({ chat: { folded: false, width: 340 }, inspector: { folded: true, width: 340 } })
  })
  it('keeps stored widths and a hidden chat, never an open panel', () => {
    const raw = JSON.stringify({ chat: { folded: true, width: 400 }, inspector: { folded: false, width: 420 } })
    expect(screenLayout(raw)).toEqual({ chat: { folded: true, width: 400 }, inspector: { folded: true, width: 420 } })
    expect(screenLayout('{nope')).toEqual(screenLayout(null))
  })
})
