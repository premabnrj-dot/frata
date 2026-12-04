import { NextResponse, type NextRequest } from 'next/server'
import { routeFor } from '@/domains/tenancy/host'
import { API_HOST, CONSOLE_HOST, EKCODE_HOST, SHOP_DOMAIN } from '@/lib/public-env'
import { updateSession } from '@/lib/supabase/middleware'
import { ekcodeCsp, isSignedInPath, isStudioPath, signedInCsp } from '@/lib/security-headers'

/**
 * One deployment, two surfaces. The console host serves /console, /login and
 * the API; every other host is a merchant's storefront and is rewritten to
 * /s/<host>/… by next.config (shopRewrites), where the tenant is looked up by
 * host on the server. Here: /s/ is refused on every other host, a malformed
 * shop host is refused, and the bare shop domain is sent to Frrata's site
 * (routeFor decides).
 */
export async function middleware(request: NextRequest) {
  const route = routeFor(request.headers.get('host'), request.nextUrl.pathname, CONSOLE_HOST, process.env.NODE_ENV === 'development', SHOP_DOMAIN, EKCODE_HOST, API_HOST)
  if (route.kind === 'not_found') return new NextResponse(null, { status: 404 })
  // The Storefront API's host (ADR-0018): no session, no cookie, no nonce. Its versioned paths never reach here (the
  // matcher skips them, so a CDN hit costs no middleware run); this is the belt to that brace.
  if (route.kind === 'api') return NextResponse.next()
  // EkCode's host (P1 task 6): www goes to the apex; its pages get their own headers here, set by this branch itself (a
  // middleware header replaces next.config's of the same name). No Supabase session work on this host.
  if (route.kind === 'ekcode_www') return NextResponse.redirect(`https://${EKCODE_HOST}${request.nextUrl.pathname}`, 308)
  if (route.kind === 'ekcode') return ekcodeResponse(request)
  // The bare shop domain (frrata.shop) holds no shop: it goes to Frrata's own site (shop addresses spec, D·0). A 307
  // while that site is the stopgap console host: browsers cache a 308 for good. 308 to frrata.com once it is attached.
  if (route.kind === 'platform_apex') return NextResponse.redirect(`https://${CONSOLE_HOST}/`, 307)
  // PLATFORM_SITE_PATHS only (owner, 2026-11-15, stopgap for Facebook app verification): served straight from the
  // normal page tree, no tenant lookup, no session work — like a shop's own page.
  if (route.kind === 'platform_site') return NextResponse.next()
  // A shop: the host rewrite in next.config (shopRewrites) serves it from /s/<host>/…; no session work here.
  if (route.kind === 'shop') return NextResponse.next()
  if (!isSignedInPath(request.nextUrl.pathname)) return updateSession(request, NextResponse.next({ request }))
  // Signed-in pages: a per-request script nonce (security review S3). Next reads it from the request's CSP header.
  const nonce = btoa(crypto.randomUUID())
  // Framed by the console itself, same origin only: the customizer's look preview, and Studio's store-only preview
  // (owner 2026-11-23: the pane is the store, never the console's /console/preview, which is DENY again).
  const p = request.nextUrl.pathname
  const framed = p.startsWith('/console/theme-preview/') || p === '/console/studio-preview' || p.startsWith('/console/studio-preview/')
  // Studio's screen frames the site's own preview on *.vercel.app (owner 2026-12-04): its frame-src says so; no other page.
  const csp = signedInCsp(nonce, process.env.NODE_ENV === 'development', framed, isStudioPath(p))
  const headers = new Headers(request.headers)
  headers.set('x-nonce', nonce)
  headers.set('content-security-policy', csp)
  // The partner workspace's "You've been signed out" returns to the same page (partner sign-in mockup screen 16): the
  // path, never the query, and only a workspace path (read back through partnerReturnPath).
  if (request.nextUrl.pathname.startsWith('/partner')) headers.set('x-frrata-path', request.nextUrl.pathname)
  else headers.delete('x-frrata-path')
  const response = await updateSession(request, NextResponse.next({ request: { headers } }))
  response.headers.set('Content-Security-Policy', csp)
  // Set here too: once the middleware overrides the request's headers, next.config's host-matched entry no longer
  // matches, and the look preview fell to DENY (found by e2e 47-look).
  response.headers.set('X-Frame-Options', framed ? 'SAMEORIGIN' : 'DENY')
  return response
}

function ekcodeResponse(request: NextRequest) {
  const path = request.nextUrl.pathname
  if (path !== '/continue') {
    const res = NextResponse.next()
    res.headers.set('Referrer-Policy', 'no-referrer')
    return res
  }
  const nonce = btoa(crypto.randomUUID())
  const csp = ekcodeCsp(nonce, process.env.NODE_ENV === 'development')
  const headers = new Headers(request.headers)
  headers.set('x-nonce', nonce)
  headers.set('content-security-policy', csp)
  const res = NextResponse.next({ request: { headers } })
  res.headers.set('Content-Security-Policy', csp)
  res.headers.set('X-Frame-Options', 'DENY')
  res.headers.set('Referrer-Policy', 'no-referrer')
  res.headers.set('Cache-Control', 'private, no-store')
  return res
}

// Image-looking paths are NOT skipped (tenancy audit 2026-11-07): /s/<other>/x.png must meet routeFor too.
// Skipped by exact path (speed review 2026-11-11): the visit beacon /fe.js (a static file, the same on every host) and
// its ingest /api/shop/e, whose route repeats routeFor's check itself (requireShop): a beacon is one invocation, not two.
// Versioned paths (/2026-12/…) are skipped on every host (V1 Storefront API, unit-economics review 2026-11-15): on the
// API host next.config's apiRewrites serve them and a middleware run would be a paid call on every CDN hit; on any
// other host they are a 404 page anyway. /api/storefront/* is NOT skipped: routeFor refuses it off the API host.
// The docs (/docs…, /llms.txt; SA1b) are skipped too: static pages, served only by the API host's rewrite; on any other
// host they are a shop's or the console's 404. Their internal path /api-docs is NOT skipped: routeFor refuses it.
export const config = {
  matcher: ['/((?!_next/static|_next/image|fe\\.js$|api/shop/e$|[0-9]{4}-[0-9]{2}/|docs(?:/|$)|llms\\.txt$).*)'],
}
