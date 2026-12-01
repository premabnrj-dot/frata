import { cleanValue } from '@/domains/analytics/attribution'
import { CODE_RE, cutCodePoints, HOST_RE, MAX_EVENTS, MAX_TAG } from '@/domains/analytics/beacon-rules'
import { SHOP_SAMPLE } from '@/domains/speed/sampling'

// =============================================================================
// FILE: src/beacon/fe.ts — THE SHOP'S VISIT BEACON (A·2; plan docs/plans/2026-11-11-guardrails-infra-a2.md, A2·2 amendment and
// its speed and security reviews). Bundled by scripts/build-beacon.mjs into public/fe.js (committed, hashed into
// BEACON_VERSION, checked by `check:beacon`), served on every shop host as /fe.js and loaded `async` by the shop shell.
// Not React and not hydrated, so no shop page's first-load script grows.
//
// It never reads location.href or hash, document.URL or cookies; it never writes to the page; it doesn't run in a frame
// or twice. It reads the path, the landing's query (A·1's own parser) and the referrer's hostname. Everything is
// queued and sent in one sendBeacon when the tab hides or the page goes, in bodies under 7,000 characters.
// =============================================================================

type Ev = Record<string, string | number | boolean>
const W = window as Window & { __fe?: 1 }
const D = document
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const NIL = undefined

function store(get: (s: Storage) => string | null | void): string | null | void {
  try { return get(sessionStorage) } catch { return NIL }
}

if (W.top === W.self && !W.__fe && !location.pathname.startsWith('/console')) {
  W.__fe = 1
  let q: Ev[] = []
  let path = ''
  let pid: string | undefined
  const seen: Record<string, 1> = {}
  const push = (e: Ev) => { if (q.length < MAX_EVENTS) q.push(e) }
  const cut = (v: string | undefined) => (v ? cutCodePoints(v, MAX_TAG) : NIL)

  /** The page's server-drawn markers: view_item (with its product) and begin_checkout, once per kind, product and path. */
  const marks = () => {
    pid = NIL
    D.querySelectorAll<HTMLElement>('[data-fe]').forEach((m) => {
      const k = m.dataset.fe
      const id = m.dataset.pid && UUID.test(m.dataset.pid) ? m.dataset.pid : NIL
      if (k === 'view_item') pid = id
      const key = `${k}${id ?? ''}${location.pathname}`
      if ((k === 'view_item' || k === 'begin_checkout') && !seen[key]) { seen[key] = 1; push(id ? { k, pid: id } : { k }) }
    })
  }

  /** A page view when the path changes (a size guide's same-URL history entry is not one). */
  const view = () => {
    const p = location.pathname
    if (p === path) return
    path = p
    const e: Ev = { k: 'page_view', p: p.slice(0, 200) }
    if (!store((s) => s.getItem('fe.l'))) {
      store((s) => s.setItem('fe.l', '1'))
      // Each key read as A·1's landingParams reads it (cleanValue of the query's value), only the nine the beacon sends
      // (speed plan 0·3: the whole key list cost the room the new vitals needed).
      const q = new URLSearchParams(location.search)
      const a = (k: string) => cleanValue(q.get(k)) ?? NIL
      const code = q.get('code')
      let rh: string | undefined
      try { rh = D.referrer ? new URL(D.referrer).hostname : NIL } catch { rh = NIL }
      const src: Record<string, string | boolean | undefined> = {
        l: true, us: cut(a('utm_source')), um: cut(a('utm_medium')), uc: cut(a('utm_campaign')),
        rh: rh && rh !== location.hostname && rh.length <= 100 && HOST_RE.test(rh) ? rh : NIL,
        cc: code && CODE_RE.test(code) ? code : NIL,
        gads: !!(a('gclid') || a('gbraid') || a('wbraid') || a('gad_source')) || NIL, srs: !!a('srsltid') || NIL, fb: !!a('fbclid') || NIL,
      }
      for (const k in src) if (src[k] !== NIL) e[k] = src[k]!
    }
    push(e)
    // The checkout leaves this flag just before it goes to the order page: one purchase per order, never per reopen.
    if (store((s) => s.getItem('fe.p'))) { store((s) => s.removeItem('fe.p')); push({ k: 'purchase' }) }
    setTimeout(marks, 0)
  }

  // Phones' Web Vitals, 1 page load in 4 (SHOP_SAMPLE): LCP, CLS (the largest session window), INP (the slowest
  // interaction), TTFB and FCP, each with the landing's path (the server keeps its template); and the shop's two marks
  // (speed plan 0·3), timed from performance.mark('frrata:add-to-bag:start' | 'frrata:pay:start') to its ':end', sent
  // when they happen, with the page they happened on. No order, bag or person rides with any of them.
  let vitals: (() => void) | undefined
  if (matchMedia('(pointer: coarse)').matches && Math.random() < SHOP_SAMPLE) {
    let lcp = 0, cls = 0, win = 0, first = 0, last = 0, inp = 0
    const P = performance, hp = location.pathname
    const obs = (type: string, f: (e: PerformanceEntry & { value?: number; hadRecentInput?: boolean; interactionId?: number }) => void, more?: object) => {
      try { new PerformanceObserver((l) => l.getEntries().forEach(f)).observe({ type, buffered: true, ...more }) } catch { /* not supported */ }
    }
    // An undefined pid is left out by JSON.stringify.
    const vital = (m: string, v: number, p: string, pid?: string) => push({ k: 'web_vital', m, v: Math.min(600000, Math.round(v)), p: p.slice(0, 200), pid: pid! })
    obs('largest-contentful-paint', (e) => { lcp = e.startTime })
    obs('layout-shift', (e) => {
      if (e.hadRecentInput) return
      if (e.startTime - last > 1000 || e.startTime - first > 5000) { first = e.startTime; win = 0 }
      last = e.startTime; win += e.value!; cls = Math.max(cls, win)
    })
    obs('event', (e) => { if (e.interactionId) inp = Math.max(inp, e.duration) }, { durationThreshold: 40 })
    obs('measure', (e) => { if (/^frrata:(add-to-bag|pay)$/.test(e.name)) vital(e.name[7] == 'a' ? 'bag' : 'pay', e.duration, path) })
    let hardPid: string | undefined
    setTimeout(() => { marks(); hardPid = pid }, 0)
    vitals = () => {
      vitals = NIL
      const all: Record<string, number | undefined> = {
        cls: cls * 1000 + 0.1, lcp, inp, fcp: P.getEntriesByName('first-contentful-paint')[0]?.startTime,
        ttfb: (P.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.responseStart,
      }
      // CLS is sent even at 0 (its 0.1 rounds away); the others only when the browser measured them.
      for (const m in all) if (all[m]) vital(m, all[m]!, hp, hardPid)
    }
  }

  const flush = () => {
    marks()
    vitals?.()
    while (q.length) {
      let n = q.length
      let body = JSON.stringify({ e: q })
      while (body.length > 7000 && n > 1) { n >>= 1; body = JSON.stringify({ e: q.slice(0, n) }) }
      q = q.slice(n)
      navigator.sendBeacon('/api/shop/e', body)
    }
  }

  // The bag's own event; a paired piece says which product it added (bag-store openBag), else it is the page's.
  W.addEventListener('frata:open-bag', (e) => {
    if (!(e as CustomEvent).detail) return
    const own = (e as CustomEvent & { product?: string }).product
    const id = own && UUID.test(own) ? own : pid
    push(id ? { k: 'add_to_cart', pid: id } : { k: 'add_to_cart' })
  })
  const pushState = history.pushState
  history.pushState = function (...a: Parameters<History['pushState']>) { pushState.apply(this, a); setTimeout(view, 0) }
  W.addEventListener('popstate', () => setTimeout(view, 0))
  W.addEventListener('pageshow', (e) => { if (e.persisted) { path = ''; view() } })
  D.addEventListener('visibilitychange', () => { if (D.visibilityState === 'hidden') flush() })
  W.addEventListener('pagehide', flush)
  if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', view)
  else view()
}
