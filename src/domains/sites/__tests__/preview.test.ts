import { describe, expect, it } from 'vitest'
import { PREVIEW_HOST_PATTERN, previewCardOf, previewLink, type PreviewRow } from '../preview'

const row = (o: Partial<PreviewRow> & { state: PreviewRow['state'] }): PreviewRow => ({
  id: 'r', createdAt: '2026-12-01T10:00:00.000Z', when: 'Today, 3:30 pm', readyAt: null, readyWhen: null, url: null, checksPassed: null, ...o,
})
const URL_OK = 'https://site-1a2b3c4d-git-studio-x-frrata-sites.vercel.app'

describe('previewLink: only this project’s host opens', () => {
  it('opens the sites team’s host', () => expect(previewLink(URL_OK)).toBe(URL_OK))
  it.each([
    null, '', 'http://site-a-frrata-sites.vercel.app', 'https://evil.vercel.app', 'https://x-frrata-sites.vercel.app.evil.com',
    'https://evil.com/-frrata-sites.vercel.app', 'https://a@site-a-frrata-sites.vercel.app', 'https://site-a-frrata-sites.vercel.app:8443',
    'https://frrata-sites.vercel.app', 'javascript:alert(1)',
  ])('refuses %s', (u) => expect(previewLink(u as string | null)).toBeNull())
  it('keeps a path off the link', () => expect(previewLink(URL_OK + '/x?y=1')).toBe(URL_OK))
  it('has a pattern constant', () => expect(PREVIEW_HOST_PATTERN.test('a-frrata-sites.vercel.app')).toBe(true))
})

describe('previewCardOf: every state', () => {
  it('registered with nothing built: nothing', () => expect(previewCardOf({ registered: true, rows: [] }).state).toBe('none'))
  it('not registered', () => expect(previewCardOf({ registered: false, rows: [] }).state).toBe('not_set_up'))
  it('a Builder’s read (registered unknown) with nothing: nothing', () => expect(previewCardOf({ registered: null, rows: [] }).state).toBe('none'))
  it('requested is queued', () => expect(previewCardOf({ registered: true, rows: [row({ state: 'requested' })] }).state).toBe('queued'))
  it('building', () => expect(previewCardOf({ registered: true, rows: [row({ state: 'building' })] }).state).toBe('building'))
  it('ready carries its link and time', () => {
    const c = previewCardOf({ registered: true, rows: [row({ state: 'ready', readyAt: '2026-12-01T10:05:00.000Z', readyWhen: 'Today, 3:35 pm', url: URL_OK, checksPassed: true })] })
    expect(c).toMatchObject({ state: 'ready', shown: { link: URL_OK, at: '2026-12-01T10:05:00.000Z', label: 'Today, 3:35 pm', checksPassed: true } })
  })
  it('ready with a foreign url has no link', () => {
    const c = previewCardOf({ registered: true, rows: [row({ state: 'ready', readyAt: '2026-12-01T10:05:00.000Z', url: 'https://evil.vercel.app' })] })
    expect(c.shown?.link).toBeNull()
  })
  it('a failed build keeps the last ready preview', () => {
    const c = previewCardOf({ registered: true, rows: [row({ id: 'n', state: 'failed' }), row({ id: 'o', state: 'ready', readyAt: '2026-12-01T09:00:00.000Z', url: URL_OK })] })
    expect(c.state).toBe('failed')
    expect(c.shown?.link).toBe(URL_OK)
  })
  it('failed, stale and canceled with nothing ready show no preview', () => {
    for (const s of ['failed', 'stale', 'canceled'] as const) expect(previewCardOf({ registered: true, rows: [row({ state: s })] })).toMatchObject({ state: s, shown: null })
  })
  it('newest building shows the older ready one', () => {
    const c = previewCardOf({ registered: true, rows: [row({ state: 'building' }), row({ state: 'ready', readyAt: '2026-12-01T09:00:00.000Z', url: URL_OK })] })
    expect(c).toMatchObject({ state: 'building', shown: { link: URL_OK } })
  })
  it('carries only whether the checks passed, never their verdict', () => {
    const c = previewCardOf({ registered: true, rows: [row({ state: 'ready', readyAt: '2026-12-01T10:00:00.000Z', url: URL_OK, checksPassed: false })] })
    expect(Object.keys(c.shown!).sort()).toEqual(['at', 'checksPassed', 'label', 'link'])
  })
})
