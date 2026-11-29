// Test-only stand-in for Supabase Auth (GoTrue). Never deployed. Like the real one since the speed plan's 1·3:
//   - it signs access tokens ES256 with its own key and publishes the public half at /auth/v1/.well-known/jwks.json,
//     so the app's getClaims() verifies them locally and asks nothing (AUTH_LOCAL_CLAIMS on);
//   - a sign-in writes a real auth.sessions row in the stack's database, and a sign-out (POST /auth/v1/logout) deletes
//     it, so a revoked session is refused by the app's own check (app_access_for_v2), not by this fake;
//   - GET /auth/v1/user answers only for a token it signed whose session row still exists (GoTrue's session_not_found).
// POST /auth/v1/otp (a sign-in email) is accepted and kept; GET /_test/otp lists the addresses asked for. Test-only:
// POST /_test/sign mints a token for a person (e2e/lib.mjs signedIn), GET /_test/calls counts the requests per path
// (the speed plan's "Auth calls per request"), POST /_test/calls zeroes it.
import http from 'node:http'
import { generateKeyPairSync, randomUUID, sign, verify } from 'node:crypto'
import postgres from 'postgres'
import { PORTS, USERS } from '../constants.mjs'

// The stack's database (e2e/stack.mjs: DB, on E2E_ADMIN_URL's server or the throwaway one on PORTS.pg), as superuser.
const server = process.env.E2E_ADMIN_URL ? (({ protocol, username, password, host }) => `${protocol}//${username}${password ? ':' + password : ''}@${host}`)(new URL(process.env.E2E_ADMIN_URL)) : `postgres://postgres@localhost:${PORTS.pg}`
const db = postgres(`${server}/frata_e2e`, { max: 2, onnotice: () => {} })

const KID = 'e2e-es256-1'
const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
const JWKS = { keys: [{ ...publicKey.export({ format: 'jwk' }), kid: KID, alg: 'ES256', use: 'sig', key_ops: ['verify'] }] }
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const P1363 = { dsaEncoding: 'ieee-p1363' }
function mint(claims) {
  const exp = claims.exp ?? Math.floor(Date.now() / 1000) + 3600
  const body = `${b64({ alg: 'ES256', typ: 'JWT', kid: KID })}.${b64({ role: 'authenticated', aud: 'authenticated', ...claims, exp })}`
  return { token: `${body}.${sign('sha256', Buffer.from(body), { key: privateKey, ...P1363 }).toString('base64url')}`, exp }
}
/** The claims of a token this fake signed and that has not expired; null for anything else (HS256, forged, expired). */
function claimsOf(token) {
  const [h, p, s] = String(token).split('.')
  if (!h || !p || !s) return null
  try {
    if (JSON.parse(Buffer.from(h, 'base64url').toString()).kid !== KID) return null
    if (!verify('sha256', Buffer.from(`${h}.${p}`), { key: publicKey, ...P1363 }, Buffer.from(s, 'base64url'))) return null
    const c = JSON.parse(Buffer.from(p, 'base64url').toString())
    return c.exp > Date.now() / 1000 ? c : null
  } catch { return null }
}
const userJson = (u) => { const now = new Date().toISOString(); return { id: u.id, email: u.email, aud: 'authenticated', role: 'authenticated', email_confirmed_at: now, app_metadata: {}, user_metadata: {}, created_at: now } }
/** A sign-in, as GoTrue makes one: the person in auth.users (confirmed), a new auth.sessions row, a token naming it. */
async function newSession(who) {
  const u = USERS[who], sessionId = randomUUID()
  await db`insert into auth.users (id, email, email_confirmed_at) values (${u.id}, ${u.email}, now()) on conflict (id) do nothing`
  await db`insert into auth.sessions (id, user_id) values (${sessionId}, ${u.id})`
  return { ...mint({ sub: u.id, email: u.email, who, session_id: sessionId }), user: u }
}

const otps = []
const usedHashes = new Set()
const calls = {}
const json = (res, status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(body === undefined ? '' : JSON.stringify(body)) }
const readBody = (req) => new Promise((resolve) => {
  let body = ''
  req.on('data', (c) => { body += c; if (body.length > 10_000) req.destroy() })
  req.on('end', () => { try { resolve(JSON.parse(body)) } catch { resolve({}) } })
})

http.createServer(async (req, res) => {
  const path = req.url.split('?')[0]
  if (!path.startsWith('/_test/')) calls[path] = (calls[path] ?? 0) + 1
  try {
    if (path === '/_test/calls') { if (req.method === 'POST') for (const k of Object.keys(calls)) delete calls[k]; return json(res, 200, calls) }
    if (path === '/_test/otp') return json(res, 200, otps)
    if (req.method === 'POST' && path === '/_test/sign') {
      const { sub, email, who, session_id, exp } = await readBody(req)
      return json(res, 200, mint({ sub, email, who, session_id, ...(exp ? { exp } : {}) }))
    }
    if (path === '/auth/v1/.well-known/jwks.json') return json(res, 200, JWKS)
    if (req.method === 'POST' && path === '/auth/v1/otp') {
      otps.push(String((await readBody(req)).email ?? '').toLowerCase())
      return json(res, 200, {})
    }
    // POST /auth/v1/verify with a token hash (the email link, /auth/confirm): `e2e-<who>-<anything>` signs <who> in, once;
    // with { email, token } (the 6-digit code): token 246810 signs in the USERS person with that email, anything else is refused.
    if (req.method === 'POST' && path === '/auth/v1/verify') {
      const j = await readBody(req)
      const hash = String(j.token_hash ?? ''), email = String(j.email ?? '').toLowerCase(), code = String(j.token ?? '')
      const byCode = !hash && email ? Object.entries(USERS).find(([, x]) => x.email === email) : null
      const who = byCode ? (code === '246810' ? byCode[0] : undefined) : /^e2e-([a-z]+)-/.exec(hash)?.[1]
      if (!who || !USERS[who] || (hash && usedHashes.has(hash))) return json(res, 403, { code: 403, error_code: 'otp_expired', msg: 'Email link is invalid or has expired' })
      if (hash) usedHashes.add(hash)
      const s = await newSession(who)
      return json(res, 200, { access_token: s.token, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: s.exp, user: userJson(s.user) })
    }
    const c = claimsOf((req.headers.authorization ?? '').replace(/^Bearer /, ''))
    const live = c && (await db`select 1 from auth.sessions where id = ${c.session_id} and user_id = ${c.sub}`).length > 0
    if (path === '/auth/v1/user') {
      if (!c) return json(res, 401, { code: 401, error_code: 'bad_jwt', msg: 'invalid JWT' })
      if (!live) return json(res, 403, { code: 403, error_code: 'session_not_found', msg: 'Session from session_id claim in JWT does not exist' })
      return json(res, 200, userJson({ id: c.sub, email: c.email }))
    }
    // Sign-out: this session (scope local, the app's), or every session of the person (global) or the others.
    if (req.method === 'POST' && path === '/auth/v1/logout') {
      if (!c) return json(res, 401, { code: 401, error_code: 'bad_jwt', msg: 'invalid JWT' })
      const scope = new URL(req.url, 'http://x').searchParams.get('scope') ?? 'global'
      if (scope === 'local') await db`delete from auth.sessions where id = ${c.session_id}`
      else if (scope === 'others') await db`delete from auth.sessions where user_id = ${c.sub} and id <> ${c.session_id}`
      else await db`delete from auth.sessions where user_id = ${c.sub}`
      res.writeHead(204); return res.end()
    }
    return json(res, 404, {})
  } catch (err) {
    console.error('[fake auth]', err?.message ?? err)
    return json(res, 500, {})
  }
}).listen(Number(process.env.PORT ?? 54321))
