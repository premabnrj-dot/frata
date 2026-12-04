'use client'

import dynamic from 'next/dynamic'
import { Suspense, useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'
import { useShortcutsEnabled } from '@/components/ui/use-shortcuts'
import { edgeOf, resize, serializeLayout, studioKeyFor, type Layout } from '@/domains/studio/layout'
import {
  BAND_QUERIES, HOME, PREVIEW_BASE, SCREEN_STORE, bandOf, framesSite, frameSrc, pagesOf, screenLayout, shouldPulse, tabFor, topRow, type Notice, type Page, type PanelTab,
} from '@/domains/studio/screen'
import { cn } from '@/lib/utils'
import { Stage } from './stage'
// Drawn on the server; their script loads after the first paint (the page's script pin, 133.4 kB). The panel loads when
// first opened, the key list on ?. Each sits in its own Suspense boundary: a lazy part with none suspends the whole page's
// hydration until every chunk has come (next/dynamic adds none for ssr parts), and the chat's box must answer first.
const TopRow = dynamic(() => import('./top-parts').then((m) => m.TopRow))
const PageTabs = dynamic(() => import('./top-parts').then((m) => m.PageTabs))
const ViewTabs = dynamic(() => import('./top-parts').then((m) => m.ViewTabs))
const Panel = dynamic(() => import('./panel').then((m) => m.Panel))
const ResizeEdge = dynamic(() => import('@/components/ui/resize-edge').then((m) => m.ResizeEdge))
const KeyList = dynamic(() => import('@/components/studio/key-list').then((m) => m.KeyList))

// =============================================================================
// THE STUDIO SCREEN (plan docs/plans/2026-12-02-studio-screen.md; mockup docs/mockups/2026-12-02-studio-screen.html,
// owner-approved 2026-12-02). A 48 px top row; the chat at the left; the preview; the panel (Design, Checks, Versions)
// closed at every visit, its widths kept in this browser (a convenience: try/catch, the defaults draw without it). The
// panel's button carries what needs the person (a count or a dot) and pulses three times for each new event, once per
// browser session. The top row gives way by width (src/domains/studio/screen.ts topRow); a phone shows Chat or Website
// from its foot and the panel as a sheet. What fills the chat is the caller's (studio-app.tsx); the screen holds no data.
// =============================================================================

const SEEN = 'frrata.studio.seen'
const subscribe = (cb: () => void) => {
  const ms = Object.values(BAND_QUERIES).map((q) => window.matchMedia(q))
  for (const m of ms) m.addEventListener('change', cb)
  return () => { for (const m of ms) m.removeEventListener('change', cb) }
}
const useBand = () => useSyncExternalStore(subscribe, () => bandOf(window.innerWidth), () => 'wide' as const)

export type ScreenApi = { phone: boolean; say: (words: string) => void; toChat: () => void }
type Props = {
  store: string
  feed: (api: ScreenApi) => React.ReactNode
  composer: (api: ScreenApi) => React.ReactNode
  /** The version tag (the only status in the top row) and the shown preview's own link (the frame shows it too). */
  tag: { words: string; working: boolean } | null
  link: string | null
  panel: { design: React.ReactNode; checks: (api: ScreenApi) => React.ReactNode; versions: React.ReactNode; toFix: number }
  notice: Notice | null
  /** Said each time it changes (the build moving). */
  said: string
}

export function Screen({ store, feed, composer, tag, link, panel, notice, said: told }: Props) {
  const band = useBand()
  const row = topRow(band)
  const phone = band === 'phone'
  const base = useId()
  const root = useRef<HTMLDivElement>(null)
  const toggleRef = useRef<HTMLButtonElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const ready = useRef(false)
  const [layout, setLayout] = useState<Layout>(() => screenLayout(null))
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<PanelTab>('design')
  const [view, setView] = useState<'chat' | 'site'>('chat')
  const [device, setDevice] = useState<'phone' | 'computer'>('phone')
  const [pages, setPages] = useState<{ tabs: Page[]; rest: Page[] }>({ tabs: [HOME], rest: [] })
  const [path, setPath] = useState('/')
  // The site's own preview once one is ready (another origin), else the old store preview; a new link starts at Home.
  const site = framesSite(link)
  const src = frameSrc(link, '/')
  const siteRef = useRef(site)
  siteRef.current = site
  const lastSrc = useRef(src)
  useEffect(() => {
    if (lastSrc.current === src) return
    lastSrc.current = src; setPath('/'); setPages({ tabs: [HOME], rest: [] })
  }, [src])
  const [pulse, setPulse] = useState(false)
  const [help, setHelp] = useState(false)
  const [said, setSaid] = useState('')
  const [keysOn, setKeysOn] = useShortcutsEnabled()
  const chatHidden = !phone && layout.chat.folded

  // The kept widths (and a hidden chat), read once; kept on every change after that. The panel always starts closed.
  useEffect(() => {
    let raw: string | null = null
    try { raw = localStorage.getItem(SCREEN_STORE) } catch { /* private window: the defaults */ }
    setLayout(screenLayout(raw))
    ready.current = true
  }, [])
  useEffect(() => { if (ready.current) try { localStorage.setItem(SCREEN_STORE, serializeLayout(layout)) } catch { /* this visit only */ } }, [layout])

  const say = useCallback((words: string) => setSaid((s) => (s === words ? `${words} ` : words)), [])
  useEffect(() => { if (told) say(told) }, [told, say])

  // The pulse: three times for an event this browser session has not seen; never again on a reload. It plays once: it
  // ends when its third beat ends (onPulsed) or the panel opens, so a mark drawn again on a close never replays it.
  const nid = notice?.id ?? null
  useEffect(() => {
    let seen: string | null = null
    try { seen = sessionStorage.getItem(SEEN) } catch { /* no storage: it pulses, once this visit */ }
    const n = nid ? { kind: 'fail' as const, id: nid } : null
    if (!shouldPulse(n, seen)) { setPulse(false); return }
    setPulse(true)
    try { sessionStorage.setItem(SEEN, nid!) } catch { /* this visit only */ }
  }, [nid])

  const showPanel = useCallback((t?: PanelTab) => { setTab((last) => t ?? tabFor(notice, last)); setOpen(true); setPulse(false) }, [notice])
  const togglePanel = () => (open ? setOpen(false) : showPanel())
  const closePanel = () => { setOpen(false); requestAnimationFrame(() => toggleRef.current?.focus()) }
  const foldChat = useCallback(() => setLayout((l) => { const n = { ...l, chat: { ...l.chat, folded: !l.chat.folded } }; say(`Chat ${n.chat.folded ? 'hidden' : 'shown'}`); return n }), [say])
  const previewOnlyOn = layout.chat.folded && !open
  const previewOnly = useCallback(() => {
    const on = layout.chat.folded && !open
    setLayout((l) => ({ ...l, chat: { ...l.chat, folded: !on } })); setOpen(false)
    say(on ? 'Chat shown' : 'Preview only')
  }, [layout.chat.folded, open, say])
  const api: ScreenApi = { phone, say, toChat: () => { setView('chat'); setOpen(false); if (layout.chat.folded) setLayout((l) => ({ ...l, chat: { ...l.chat, folded: false } })) } }

  // The keys (src/domains/studio/layout.ts studioKeyFor): [ the chat, ] the panel, \ preview only, 1 3 4 the panel's
  // tabs (Code is hidden), ? the list, F6 the regions on screen.
  const live = useRef({ foldChat, togglePanel, showPanel, previewOnly, phone, keysOn })
  live.current = { foldChat, togglePanel, showPanel, previewOnly, phone, keysOn }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target instanceof HTMLElement ? e.target : document.body
      const k = studioKeyFor({
        key: e.key, shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey, phone: live.current.phone,
        target: { tag: t.tagName, editable: t.isContentEditable, type: t instanceof HTMLInputElement ? t.type : null },
        modalOpen: !!document.querySelector('dialog[open]'), enabled: live.current.keysOn,
      })
      if (!k || (k.do === 'tab' && k.tab === 'code')) return
      e.preventDefault()
      if (k.do === 'toggle') { if (k.side === 'chat') live.current.foldChat(); else live.current.togglePanel() }
      else if (k.do === 'previewOnly') live.current.previewOnly()
      else if (k.do === 'tab') live.current.showPanel(k.tab as PanelTab)
      else if (k.do === 'help') setHelp(true)
      else {
        const regions = [...(root.current?.querySelectorAll<HTMLElement>('[data-region]') ?? [])].filter((r) => r.offsetParent !== null)
        const at = regions.findIndex((r) => r.contains(document.activeElement))
        const n = regions.length
        regions[at < 0 ? (k.back ? n - 1 : 0) : (at + (k.back ? n - 1 : 1)) % n]?.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  // The website's pages: Home, then the store's own header links, read from the frame once it loads (same origin; no
  // script runs inside it). A tab moves the frame; a link followed inside the frame moves the tab. The site's preview is
  // another origin: nothing in it can be read, so it keeps Home and the path the screen last sent it to.
  const onFrame = () => {
    if (siteRef.current) return
    try {
      const doc = frame.current?.contentDocument
      const at = frame.current?.contentWindow?.location.pathname
      if (doc) {
        const next = pagesOf([...doc.querySelectorAll('header a[href]')].map((a) => ({ href: a.getAttribute('href') ?? '', text: a.textContent ?? '' })), PREVIEW_BASE)
        setPages((p) => (JSON.stringify(p) === JSON.stringify(next) ? p : next))
      }
      if (at?.startsWith(PREVIEW_BASE)) setPath(at.slice(PREVIEW_BASE.length) || '/')
    } catch { /* the frame is another document now: the tabs stay as they were */ }
  }
  // A frame that loaded before this script did: read it now.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { try { if (frame.current?.contentDocument?.readyState === 'complete') onFrame() } catch { /* another origin */ } }, [])
  const go = (p: string) => {
    setPath(p)
    const url = frameSrc(link, p)
    try { frame.current?.contentWindow?.location.replace(url) } catch { if (frame.current) frame.current.src = url }
  }

  const top = <Suspense><TopRow base={base} previewId={`${base}-preview`} panelId={`${base}-inspector`} phone={phone} row={row} chatHidden={chatHidden} store={store}
    pages={pages} path={path} onGo={go} tag={tag} device={device} onDevice={setDevice} link={link} notice={notice} pulse={pulse} onPulsed={() => setPulse(false)} open={open}
    onToggle={togglePanel} toggleRef={toggleRef} chatFolded={layout.chat.folded} previewOnly={previewOnlyOn} onFold={foldChat} onPreviewOnly={previewOnly} onKeys={() => setHelp(true)} /></Suspense>
  const pageTabs = <Suspense><PageTabs base={`${base}-page`} controls={`${base}-preview`} tabs={pages.tabs} rest={pages.rest} path={path} onGo={go} /></Suspense>
  const panelView = open
    ? <Suspense><Panel id={`${base}-inspector`} base={`${base}-panel`} phone={phone} over={row.panelOver} width={layout.inspector.width} onWidth={(w) => setLayout((l) => resize(l, 'inspector', w))}
        tab={tab} onTab={(t) => showPanel(t)} onClose={closePanel} toFix={panel.toFix}>
        {{ design: panel.design, checks: panel.checks(api), versions: panel.versions }}
      </Panel></Suspense>
    : null

  const stage = <Stage id={`${base}-preview`} src={src} frame={frame} onLoad={onFrame} device={phone ? 'phone' : device} phone={phone} building={!!tag?.working} label={tag?.words ?? ''}
    className={phone ? 'col-start-1 row-start-2' : 'col-start-2 row-start-2'}
    pages={row.pagesOverPreview ? <div className="flex justify-center px-3 pt-2">{pageTabs}</div> : null} hidden={phone && view !== 'site'} />
  const chatEdge = edgeOf('chat', layout.chat.width)
  const chat = (
    <aside id={`${base}-chat`} aria-label="Chat" data-region tabIndex={-1} hidden={chatHidden || (phone && view !== 'chat')}
      className={cn('relative col-start-1 row-start-2 grid min-h-0 min-w-0 grid-rows-[minmax(0,1fr)_auto] bg-card outline-none', !phone && 'border-r border-border')}>
      {feed(api)}
      {composer(api)}
      {phone ? null : <Suspense><ResizeEdge label="Resize chat" controls={`${base}-chat`} {...chatEdge} onChange={(w) => setLayout((l) => resize(l, 'chat', w))} /></Suspense>}
    </aside>
  )
  const skip = <a href={`#${base}-preview`} className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-card focus:p-2">Skip to the preview</a>
  const tail = <>
    <p role="status" aria-live="polite" className="sr-only">{said}</p>
    {help ? <Suspense><KeyList open onClose={() => setHelp(false)} enabled={keysOn} onEnabled={setKeysOn} screen /></Suspense> : null}
  </>

  if (phone) return (
    <div ref={root} data-neel="" data-shell="" className="relative grid h-dvh grid-rows-[48px_minmax(0,1fr)_60px] overflow-hidden bg-background text-sm text-foreground">
      {skip}
      {top}
      {chat}{stage}
      <nav aria-label="Studio views" data-region tabIndex={-1} className="flex items-center border-t border-border bg-side px-3 py-1.5 outline-none">
        <Suspense><ViewTabs base={`${base}-view`} view={view} onView={setView} /></Suspense>
      </nav>
      {panelView}{tail}
    </div>
  )

  return (
    <div ref={root} data-neel="" data-shell="" className="relative grid h-dvh grid-rows-[48px_minmax(0,1fr)] overflow-hidden bg-background text-sm text-foreground"
      style={{ gridTemplateColumns: `${chatHidden ? 0 : layout.chat.width}px minmax(0,1fr) ${open && !row.panelOver ? layout.inspector.width : 0}px` }}>
      {skip}
      {top}
      {panelView}{chat}{stage}{tail}
    </div>
  )
}
