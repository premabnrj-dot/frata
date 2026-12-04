// =============================================================================
// FILE: src/domains/studio/screen.ts — THE STUDIO SCREEN'S RULES (plan docs/plans/2026-12-02-studio-screen.md; mockup
// docs/mockups/2026-12-02-studio-screen.html, owner-approved 2026-12-02). Pure: what the panel's button carries and which
// tab it opens, when its mark pulses, what the top row holds at a width, the version tag, the website's pages from the
// preview's own links, and the widths kept in this browser (the five steps: ./steps.ts). The screen
// (src/app/(partner)/partner/studio/_live/screen.tsx) draws the answers; the card and the chat come from the server as
// before (src/domains/sites/preview.ts, src/lib/queries/studio.ts).
// =============================================================================

import type { CardState, PreviewCard } from '@/domains/sites/preview'
import { isPreviewOriginShape } from '@/domains/sites/team'
import { PANELS, parseLayout, type Layout } from './layout'

// ─── What the preview frame loads ────────────────────────────────────────────────────────────────────────────────────

/** The old store-only preview (the theme read path, same origin): the frame's address while the site has no ready preview. */
export const PREVIEW_BASE = '/console/studio-preview'

/** The frame's address for a picked page (owner 2026-12-04, "Link today, own address later"): the site's ready preview
 *  link (the card's `shown.link`, previewOrigin on the server, its shape checked again here) plus the page's path; with
 *  none, or a link or path that isn't one, the old store preview. Never any other host. */
export function frameSrc(link: string | null | undefined, path: string): string {
  const p = /^\/(?![/\\])[^\s\\#]*$/.test(path) ? path : '/'
  if (link && isPreviewOriginShape(link)) {
    try { if (new URL(p, link).origin === link) return `${link}${p}` } catch { /* falls to the old frame */ }
  }
  return p === '/' ? PREVIEW_BASE : `${PREVIEW_BASE}${p}`
}

/** True when the frame shows the site's own preview (another origin: its links can't be read from here). */
export const framesSite = (link: string | null | undefined): boolean => !!link && isPreviewOriginShape(link)

// ─── The panel's button: its mark, its pulse, the tab it opens ───────────────────────────────────────────────────────

export type PanelTab = 'design' | 'checks' | 'versions'
export const PANEL_TABS = ['design', 'checks', 'versions'] as const satisfies readonly PanelTab[]
const STOPPED: readonly CardState[] = ['failed', 'stale', 'canceled']
/** What needs the person, once: a build that did not finish (a dot) or checks to fix on the shown version (a count).
 *  `id` names the event, so a pulse plays once for each. */
export type Notice = { kind: 'fail'; id: string } | { kind: 'fix'; id: string; count: number }

export function noticeOf(card: Pick<PreviewCard, 'state' | 'toFix'> & { shown: { id: string; checksPassed: boolean | null } | null }, latestId: string | null): Notice | null {
  if (STOPPED.includes(card.state) && latestId) return { kind: 'fail', id: `fail:${latestId}` }
  if (card.state === 'ready' && card.shown?.checksPassed === false) return { kind: 'fix', id: `fix:${card.shown.id}`, count: card.toFix }
  return null
}

/** The pulse plays for an event this browser session has not seen (never again on a reload: the caller keeps `seen`). */
export const shouldPulse = (n: Notice | null, seen: string | null): boolean => n !== null && n.id !== seen

/** The tab the panel's button opens: the one that needs the person, else the last one open. */
export const tabFor = (n: Notice | null, last: PanelTab): PanelTab => (n?.kind === 'fix' ? 'checks' : n?.kind === 'fail' ? 'versions' : last)

/** The button's name, with what needs the person ("Show Design, Checks and Versions. 1 check to fix"). */
export function panelName(open: boolean, n: Notice | null): string {
  const said = n?.kind === 'fix' ? `. ${n.count > 0 ? `${n.count} ${n.count === 1 ? 'check' : 'checks'} to fix` : 'Checks to fix'}` : n?.kind === 'fail' ? '. Build failed' : ''
  return `${open ? 'Hide' : 'Show'} Design, Checks and Versions${said}`
}

// ─── The version tag: the only status in the top row ─────────────────────────────────────────────────────────────────

export function versionTag(card: Pick<PreviewCard, 'state'> & { shown: { version: number } | null }, latest: number | null): { words: string; working: boolean } | null {
  if ((card.state === 'queued' || card.state === 'building') && latest !== null) return { words: `Building v${latest}`, working: true } // PREVIEW_WORDS.building, kept out of the first load
  if (card.state === 'not_set_up') return { words: 'Not set up yet', working: false } // PREVIEW_WORDS.notSetUp
  return card.shown ? { words: `v${card.shown.version}`, working: false } : null
}

// ─── The top row by width (mockup § The top row as the window narrows) ──────────────────────────────────────────────

export type Band = 'wide' | 'mid' | 'narrow' | 'phone'
export const PHONE_BELOW = 768
export const bandOf = (width: number): Band => (width < PHONE_BELOW ? 'phone' : width < 1024 ? 'narrow' : width < 1180 ? 'mid' : 'wide')
/** The media queries the screen listens to, one a band edge. */
export const BAND_QUERIES = { phone: '(max-width: 767px)', narrow: '(max-width: 1023px)', mid: '(max-width: 1179px)' } as const

export type RowItem = 'back' | 'store' | 'pages' | 'version' | 'device' | 'open' | 'panel' | 'more'
export type MoreItem = 'hideChat' | 'previewOnly' | 'keys' | 'device' | 'open'
export type TopRow = { row: readonly RowItem[]; more: readonly MoreItem[]; panelOver: boolean; pagesOverPreview: boolean }

const BASE_MORE: readonly MoreItem[] = ['hideChat', 'previewOnly', 'keys']
export function topRow(band: Band): TopRow {
  switch (band) {
    case 'wide': return { row: ['back', 'store', 'pages', 'version', 'device', 'open', 'panel', 'more'], more: BASE_MORE, panelOver: false, pagesOverPreview: false }
    case 'mid': return { row: ['back', 'store', 'pages', 'version', 'panel', 'more'], more: [...BASE_MORE, 'device', 'open'], panelOver: false, pagesOverPreview: false }
    case 'narrow': return { row: ['back', 'store', 'pages', 'version', 'panel', 'more'], more: [...BASE_MORE, 'device', 'open'], panelOver: true, pagesOverPreview: false }
    case 'phone': return { row: ['back', 'store', 'version', 'open', 'panel'], more: [], panelOver: false, pagesOverPreview: true }
  }
}

// ─── The website's pages (owner call 4) ──────────────────────────────────────────────────────────────────────────────

export type Page = { path: string; label: string }
export const HOME: Page = { path: '/', label: 'Home' }
/** A shopper's own places, never a page of the website: the bag, checkout, search, an account or an order. */
const NOT_PAGES = /^\/(bag|cart|checkout|search|account|orders?|login)(\/|$)/
/** The pages as tabs: Home first, then the store's own header links in order, each path once (a path inside `base`,
 *  without it). The first four are tabs; the rest go in a menu at the tabs' end. */
export function pagesOf(links: readonly { href: string; text: string }[], base: string): { tabs: Page[]; rest: Page[] } {
  const seen = new Set(['/'])
  const all: Page[] = [HOME]
  for (const l of links) {
    if (l.href !== base && !l.href.startsWith(`${base}/`)) continue
    const path = (l.href.slice(base.length) || '/').split(/[?#]/)[0]!
    const label = l.text.replace(/\s+/g, ' ').trim()
    if (!label || label.length > 40 || seen.has(path) || NOT_PAGES.test(path)) continue
    seen.add(path)
    all.push({ path, label })
  }
  return { tabs: all.slice(0, 4), rest: all.slice(4) }
}

// ─── Widths kept in this browser; the panel closed at every visit (owner call 1) ────────────────────────────────────

/** The screen's panels as drawn: chat 340, the panel 340, each within the workbench's limits. */
export const SCREEN_WIDTH = { chat: 340, panel: 340 } as const
export const SCREEN_STORE = 'frrata.studio.screen'

/** The stored layout's widths and whether the chat is hidden; the panel always starts closed. */
export function screenLayout(raw: string | null | undefined): Layout {
  const l = parseLayout(raw) ?? { chat: { folded: false, width: SCREEN_WIDTH.chat }, inspector: { folded: true, width: SCREEN_WIDTH.panel } }
  return { chat: l.chat, inspector: { folded: true, width: Math.min(PANELS.inspector.max, Math.max(PANELS.inspector.min, l.inspector.width)) } }
}
