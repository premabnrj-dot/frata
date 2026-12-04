// A fake protected preview host for the gate's tests (V2a 1·9; e2e/fakes style, in memory: the gate's host rule only
// lets it reach `https://site-<8>-…-<slug>.vercel.app`, so no local server can stand in for one). It answers like a
// Vercel deployment behind Deployment Protection: 401 without the right bypass header (or, with `secret` null, one with
// protection off: owner 2026-12-04, every request served). It records every request (URL,
// redirect mode, whether the bypass header was present), never the header's value.
import type { Fetcher } from '../gate'

export type FakePage = { status?: number; type?: string; body: string; headers?: Record<string, string> }
export type FakeCall = { url: string; redirect: RequestRedirect | undefined; bypass: boolean; ms: number }

export const FAKE_SECRET = 'bypass-test-secret-v2a9'

/** The starter's shape: home links a product and a collection; each page has the noindex meta and its own scripts. */
export function starterPages(over: Record<string, FakePage | 'hang' | 'refuse'> = {}): Record<string, FakePage | 'hang' | 'refuse'> {
  const head = '<meta name="robots" content="noindex"><script src="/_next/static/chunks/main.js" async></script>'
  return {
    '/': { body: `<!doctype html><html><head>${head}</head><body><a href="/products/kurta-blue">Kurta</a><a href="/collections/new">New</a></body></html>` },
    '/products/kurta-blue': { body: `<!doctype html><html><head>${head}<script src="/_next/static/chunks/product.js"></script></head><body>₹1,499</body></html>` },
    '/collections/new': { body: `<!doctype html><html><head>${head}</head><body>New</body></html>` },
    '/robots.txt': { type: 'text/plain', body: 'User-Agent: *\nDisallow: /\n' },
    '/_next/static/chunks/main.js': { type: 'application/javascript', body: 'self.__next=1;'.repeat(200) },
    '/_next/static/chunks/product.js': { type: 'application/javascript', body: 'export const p=1;' },
    ...over,
  }
}

/** A fetcher serving `pages` on `origin` only; anything else is a refused connection. */
export function fakePreview(origin: string, pages: Record<string, FakePage | 'hang' | 'refuse'>, secret: string | null = FAKE_SECRET) {
  const calls: FakeCall[] = []
  const fetcher: Fetcher = async (url, init, ms) => {
    const h = new Headers(init.headers)
    calls.push({ url, redirect: init.redirect, bypass: h.has('x-vercel-protection-bypass'), ms })
    const u = new URL(url)
    if (u.origin !== origin) throw new TypeError('fetch failed')
    const page = pages[u.pathname + u.search]
    if (page === 'refuse') throw new TypeError('fetch failed')
    if (page === 'hang') {
      return new Promise((_, reject) => init.signal?.addEventListener('abort', () => reject(init.signal?.reason ?? new Error('aborted')), { once: true }))
    }
    if (secret !== null && h.get('x-vercel-protection-bypass') !== secret) return new Response('Authentication Required', { status: 401, headers: { 'content-type': 'text/html' } })
    if (!page) return new Response('Not found', { status: 404, headers: { 'content-type': 'text/html' } })
    return new Response(page.body, { status: page.status ?? 200, headers: { 'content-type': page.type ?? 'text/html; charset=utf-8', ...page.headers } })
  }
  return { fetcher, calls }
}
