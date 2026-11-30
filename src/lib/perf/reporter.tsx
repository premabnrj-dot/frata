'use client'

import { useEffect } from 'react'

// =============================================================================
// FILE: src/lib/perf/reporter.tsx — THE SIGNED-IN SPEED REPORTER (plan 2026-11-29-speed SP·0 0·2; spec § How it is
// measured 2). Mounted once by the shell (src/components/shell/app-shell.tsx, through reporter-late.tsx) on Console, Admin
// and the partner workspace, as its own late chunk: after hydration, so no page's first load grows (speed plan 1·10; it
// cost the shell chunk 0.9 kB on every page when it was bundled there).
//
// What it sends to /api/perf (src/lib/perf/ingest.ts checks it all again): the path (the server keeps a template), a
// metric and a number. Never a query, a selector, a URL or anything about the person; the server decides who and which
// store. Every load reports (src/domains/speed/sampling.ts: 100 % on signed-in surfaces).
//   - The landing page's Web Vitals, as the shop beacon reads them: TTFB, FCP, LCP, CLS (×1000), and INP per page (the
//     slowest interaction). Not next/web-vitals: useReportWebVitals brings web-vitals' compiled build, 2.87 kB gzipped
//     on its own, against this file's 1.5 kB budget (architecture review M12); the beacon's observers are a third of it.
//   - nav: a click on a link to another page (or startNavigation(), the leave guard's move) until the NEW page's content
//     is in the document: a [data-page-ready] element (the page header) that is a different node from the page left,
//     outside any [data-loading] skeleton and any aria-busy region. A skeleton never counts, so drawing one sooner can't
//     improve this number (architecture review M1). Until every page header carries the marker, the page's h1 stands in.
// Sent in one sendBeacon when the tab hides or the page goes, or every 25 entries.
// =============================================================================

type Entry = { p: string; m: string; v: number }
type Shift = PerformanceEntry & { value: number; hadRecentInput: boolean }
type Interaction = PerformanceEntry & { interactionId?: number }

const READY = '[data-page-ready],#content h1'
const START = 'frata:navigation-start'

function start() {
  const W = window as Window & { __perf?: 1 }
  if (W.__perf || !/^\/(console|admin|partner)(\/|$)/.test(location.pathname)) return
  W.__perf = 1
  const D = document, P = performance, q: Entry[] = [], land = location.pathname
  const send = () => { while (q.length) navigator.sendBeacon('/api/perf', JSON.stringify({ e: q.splice(0, 25) })) }
  const put = (p: string, m: string, v: number) => {
    if (p.length <= 200 && v >= 0) q.push({ p, m, v: Math.min(600_000, Math.round(v)) })
    if (q.length >= 25) send()
  }
  const obs = (type: string, f: (e: PerformanceEntry) => void, more?: object) => {
    try { new PerformanceObserver((l) => l.getEntries().forEach(f)).observe({ type, buffered: true, ...more }) } catch { /* not supported */ }
  }

  let lcp = 0, cls = 0, win = 0, first = 0, last = 0, landed = false
  const inp: Record<string, number> = {}
  obs('largest-contentful-paint', (e) => { lcp = e.startTime })
  obs('layout-shift', (e) => {
    const s = e as Shift
    if (s.hadRecentInput) return
    if (s.startTime - last > 1000 || s.startTime - first > 5000) { first = s.startTime; win = 0 }
    last = s.startTime; win += s.value; cls = Math.max(cls, win)
  })
  obs('event', (e) => { if ((e as Interaction).interactionId) { const p = location.pathname; inp[p] = Math.max(inp[p] ?? 0, e.duration) } }, { durationThreshold: 40 })
  obs('paint', (e) => { if (e.name === 'first-contentful-paint') put(land, 'fcp', e.startTime) })
  const hard = P.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
  if (hard) put(land, 'ttfb', hard.responseStart)

  const hide = () => {
    if (!landed) { landed = true; if (lcp) put(land, 'lcp', lcp); put(land, 'cls', cls * 1000) }
    for (const p in inp) { put(p, 'inp', inp[p]!); delete inp[p] }
    send()
  }
  D.addEventListener('visibilitychange', () => { if (D.visibilityState === 'hidden') hide() })
  addEventListener('pagehide', hide)

  // The soft navigation: from the click to the new page's content.
  const ready = () => { for (const el of D.querySelectorAll(READY)) if (!el.closest('[data-loading],[aria-busy="true"]')) return el; return null }
  let t0 = 0, from = '', old: Element | null = null, mo: MutationObserver | undefined, stop: ReturnType<typeof setTimeout> | undefined
  const done = () => { mo?.disconnect(); clearTimeout(stop) }
  const check = () => {
    const el = ready()
    if (location.pathname === from || !el || el === old) return
    done()
    const p = location.pathname
    requestAnimationFrame(() => put(p, 'nav', P.now() - t0))
  }
  const go = () => {
    done()
    t0 = P.now(); from = location.pathname; old = ready()
    mo = new MutationObserver(check)
    mo.observe(D.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-busy', 'data-loading'] })
    stop = setTimeout(done, 10_000)
  }
  D.addEventListener('click', (e) => {
    if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    const a = (e.target as Element).closest?.('a')
    if (!a || a.target === '_blank' || a.hasAttribute('download')) return
    const u = new URL(a.href, location.href)
    if (u.origin === location.origin && u.pathname !== location.pathname) go()
  })
  addEventListener(START, go)
}

/** Renders nothing; starts once per tab. */
export function PerfReporter() {
  useEffect(start, [])
  return null
}
