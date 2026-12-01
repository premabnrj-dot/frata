#!/usr/bin/env node
// =============================================================================
// THE STOREFRONT API'S CACHE, PROVED UNDER `next start` (V1 plan § SA0·4–5; speed and impact reviews 2026-11-15).
// Against a production build made with NEXT_PUBLIC_API_HOST set, and the throwaway proof database:
//   - a live key's answer is a cached copy: the second read is a HIT, and the copy carries the tags a change purges
//     (`skey:<sha256 hex>` and `shop:<tenant>`);
//   - a test key's answer is never cached (no HIT, `private, no-store`);
//   - a key-shaped path for another host, a bad shape or an unknown key is a 404 with the one body;
//   - S5a·5: each version this build serves (2026-12 and 2027-01) the same way, and a build key in the Frrata-Key header
//     (the h/ tree) is never cached and carries no CORS header;
//   - S5a·6: 2027-01's `policies` is a cached copy tagged shop:<t>:settings; 2026-12 has no such path. With the save
//     step (AUTH_PORT and CONSOLE_HOST, below): an own-words save (Settings › Policies' savePolicyPages, posted as the
//     store's owner through the fake sign-in) makes the next policies read a fresh copy with the new words while the
//     catalogue's copy (collections) stays a HIT: the save purges `settings`, never the catalogue.
// Usage (PERIOD=1 adds the 65 s period check): ADMIN_URL=postgres://postgres@localhost:54330/frata_proof API_HOST=api.frrata.test
//   DATABASE_URL=postgresql://frata_app:x@localhost:54330/frata_proof node scripts/verify/api-isr.mjs
// (build first: NEXT_PUBLIC_API_HOST=api.frrata.test DATABASE_URL=… npm run build). Hosts go through node:http:
// undici drops a Host header (frata-gotchas). The save step needs a build that signs in through the fake auth:
//   NEXT_PUBLIC_SUPABASE_URL=http://localhost:<AUTH_PORT> NEXT_PUBLIC_SUPABASE_ANON_KEY=local-anon
//   NEXT_PUBLIC_CONSOLE_HOST=<CONSOLE_HOST> (and NEXT_PUBLIC_API_HOST) npm run build, then AUTH_PORT=… CONSOLE_HOST=… here.
// =============================================================================
import { spawn } from 'node:child_process'
import { USERS } from '../../e2e/constants.mjs'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import http from 'node:http'
import { createRequire } from 'node:module'

const ADMIN_URL = process.env.ADMIN_URL
const API = process.env.API_HOST ?? 'api.frrata.test'
const PORT = Number(process.env.PORT ?? 3191)
const AUTH_PORT = process.env.AUTH_PORT, CONSOLE = process.env.CONSOLE_HOST
if (!ADMIN_URL) { console.error('set ADMIN_URL to the throwaway proof database'); process.exit(2) }
const postgres = createRequire(import.meta.url)('postgres')
const su = postgres(ADMIN_URL, { max: 1, onnotice: () => {} })

// The key's shape, as src/domains/storefront-api/keys.ts makes it (CRC32 of prefix + body, base62).
const B62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'
const crc32 = (s) => { let c, crc = 0xffffffff; for (let i = 0; i < s.length; i++) { c = (crc ^ s.charCodeAt(i)) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = c ^ (crc >>> 8) } return (crc ^ 0xffffffff) >>> 0 }
const check = (head) => { let n = crc32(head), out = ''; for (let i = 0; i < 6; i++) { out = B62[n % 62] + out; n = Math.floor(n / 62) } return out }
const newKey = (prefix) => { let body = ''; while (body.length < 32) for (const b of randomBytes(32)) { if (b < 248 && body.length < 32) body += B62[b % 62] } return prefix + body + check(prefix + body) }
const hex = (k) => createHash('sha256').update(k).digest('hex')

const get = (path, host = API, headers = {}, method = 'GET', body = null) => new Promise((res, rej) => {
  const r = http.request({ host: '127.0.0.1', port: PORT, path, method, headers: { host, ...headers } }, (m) => { let b = ''; m.on('data', (d) => (b += d)); m.on('end', () => res({ status: m.statusCode, headers: m.headers, body: b })) })
  r.on('error', rej); if (body) r.write(body); r.end()
})

/** A server action posted as `who` (e2e/lib.mjs signedIn's cookie; the fake auth names the person from the token). */
async function asOwner(file, name, args) {
  const m = JSON.parse(readFileSync('.next/server/server-reference-manifest.json', 'utf8')).node
  const id = Object.entries(m).find(([, v]) => v.filename === file && v.exportedName === name)?.[0]
  if (!id) throw new Error(`no server action ${name} in ${file}`)
  const u = USERS.owner, exp = Math.floor(Date.now() / 1000) + 3600
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
  const token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: u.id, email: u.email, who: 'owner', role: 'authenticated', aud: 'authenticated', exp, session_id: randomUUID() })}.sig`
  const session = { access_token: token, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: exp, user: { id: u.id, email: u.email, aud: 'authenticated' } }
  return get('/console/settings/policies', CONSOLE, { 'next-action': id, accept: 'text/x-component', 'content-type': 'text/plain;charset=UTF-8', origin: `http://${CONSOLE}`,
    cookie: `sb-localhost-auth-token=base64-${Buffer.from(JSON.stringify(session)).toString('base64url')}` }, 'POST', JSON.stringify(args))
}

// Next 15.5 keeps a cached route's copy under .next/server/route-cache/APP_ROUTE/<build>/$/<path>.meta: its tags.
const find = (dir, end) => { try { return readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? find(p, end) : p.endsWith(end) ? [p] : [] }) } catch { return [] } }
const tagsOf = (path) => { const meta = find('.next/server', `${path}.meta`)[0]; return meta ? String(JSON.parse(readFileSync(meta, 'utf8')).headers?.['x-next-cache-tags'] ?? '') : '' }
const problems = []
const expect = (ok, what) => { if (!ok) problems.push(what) }
const tenant = randomUUID(), domain = randomUUID(), tag = String(Date.now() % 1_000_000)
const live = newKey('frs_pub_'), test = newKey('frs_test_'), build = newKey('frs_build_')
const VERSIONS = ['2026-12', '2027-01']
const maker = randomUUID()
const server = spawn('npx', ['next', 'start', '-p', String(PORT)], { env: { ...process.env, NEXT_PUBLIC_API_HOST: API }, stdio: ['ignore', 'ignore', 'ignore'], detached: true })
try {
  await su`insert into tenants (id, slug, name) values (${tenant}, ${`isr${tag}`}, 'ISR proof')`
  await su`insert into shop_settings (tenant_id, pickup_pincode, legal_name) values (${tenant}, '452009', 'ISR Proof LLP')`
  await su`insert into shop_domains (id, tenant_id, host, apex, with_www, claimed_by, proved_at, cert_ok_at) values (${domain}, ${tenant}, ${`checkout.isr${tag}.in`}, ${`isr${tag}.in`}, false, ${randomUUID()}, now(), now())`
  await su`update shop_settings set site_origin = ${`https://isr${tag}.in`}, site_domain_id = ${domain} where tenant_id = ${tenant}`
  await su`insert into storefront_keys (tenant_id, kind, name, hash, prefix, created_by, expires_at) values
    (${tenant}, 'public', 'Website', ${hex(live)}, ${live.slice(0, 14)}, ${randomUUID()}, null),
    (${tenant}, 'test', 'Preview', ${hex(test)}, ${test.slice(0, 15)}, ${randomUUID()}, ${new Date(Date.now() + 86_400_000)})`
  // A build key answers while the person who made it is a member of the store (app_storefront_key).
  await su`insert into members (tenant_id, user_id, role) values (${tenant}, ${maker}, 'owner')`
  await su`insert into storefront_keys (tenant_id, kind, name, hash, prefix, created_by, expires_at, purpose) values
    (${tenant}, 'build', 'Build', ${hex(build)}, ${build.slice(0, 16)}, ${maker}, ${new Date(Date.now() + 3_600_000)}, 'developer')`
  await su`insert into shop_policies (tenant_id, kind, body, updated_by) values (${tenant}, 'privacy', 'Privacy in our own words.', ${maker})`
  // The save step's signed-in owner (the fake auth's USERS.owner).
  if (AUTH_PORT && CONSOLE) await su`insert into members (tenant_id, user_id, role) values (${tenant}, ${USERS.owner.id}, 'owner')`
  const fake = AUTH_PORT && CONSOLE ? spawn('node', ['e2e/fakes/auth.mjs'], { env: { ...process.env, PORT: AUTH_PORT }, stdio: 'ignore', detached: true }) : null
  for (let i = 0; i < 60; i++) { try { await get('/2026-12/openapi.json'); break } catch { await new Promise((r) => setTimeout(r, 500)) } }

  for (const v of VERSIONS) {
    const a = await get(`/${v}/k/${live}/shop`), b = await get(`/${v}/k/${live}/shop`)
    expect(a.status === 200 && JSON.parse(a.body).legal?.legalName === 'ISR Proof LLP', `${v} live shop answered ${a.status} ${a.body.slice(0, 120)}`)
    expect(b.headers['x-nextjs-cache'] === 'HIT', `${v} second live read was ${b.headers['x-nextjs-cache']}, not a HIT`)
    expect(a.headers['access-control-allow-origin'] === '*' && !a.headers['set-cookie'], `${v} live read: CORS * and no cookie`)
    expect(a.headers['frrata-api-version'] === v, `${v} live read named version ${a.headers['frrata-api-version']}`)
    // Speed plan 2·6: an explicit header, kept by Next and the CDN (a hit carries it too).
    const LIVE_CC = 'public, max-age=60, s-maxage=3600, stale-while-revalidate=86400'
    expect(a.headers['cache-control'] === LIVE_CC && b.headers['cache-control'] === LIVE_CC, `${v} live Cache-Control was "${a.headers['cache-control']}" then "${b.headers['cache-control']}", not "${LIVE_CC}"`)
    const tags = tagsOf(`${v}/k/${live}/shop`)
    expect(tags.includes(`skey:${hex(live)}`), `${v}: the cached copy lacks skey:<hex> (tags: ${tags || 'none'})`)
    expect(tags.includes(`shop:${tenant}`), `${v}: the cached copy lacks shop:<tenant> (tags: ${tags || 'none'})`)

    // Store content (lane B's seam): the same cached tree, the same hour.
    const ca = await get(`/${v}/k/${live}/content`), cb = await get(`/${v}/k/${live}/content`)
    expect(ca.status === 200 && Array.isArray(JSON.parse(ca.body).announcements), `${v} content answered ${ca.status} ${ca.body.slice(0, 120)}`)
    expect(cb.headers['x-nextjs-cache'] === 'HIT', `${v} second content read was ${cb.headers['x-nextjs-cache']}, not a HIT`)

    const t1 = await get(`/${v}/k/${test}/shop`), t2 = await get(`/${v}/k/${test}/shop`)
    expect(t1.status === 200 && t2.status === 200, `${v} test key answered ${t1.status}/${t2.status}`)
    expect(t2.headers['x-nextjs-cache'] !== 'HIT' && /private, no-store/.test(String(t2.headers['cache-control'])), `${v}: a test answer was cached (${t2.headers['x-nextjs-cache']}, ${t2.headers['cache-control']})`)

    // The header tree (G·2): a build key in Frrata-Key, never cached, no CORS header of any kind.
    const h1 = await get(`/${v}/shop`, API, { 'frrata-key': build }), h2 = await get(`/${v}/shop`, API, { 'frrata-key': build })
    expect(h1.status === 200 && h2.status === 200, `${v} build key answered ${h1.status}/${h2.status} ${h1.body.slice(0, 80)}`)
    expect(h2.headers['x-nextjs-cache'] !== 'HIT' && /private, no-store/.test(String(h2.headers['cache-control'])), `${v}: a build-key answer was cached (${h2.headers['x-nextjs-cache']}, ${h2.headers['cache-control']})`)
    expect(!Object.keys(h1.headers).some((k) => k.startsWith('access-control-')), `${v}: the header tree answered a CORS header`)
    expect(String(h1.headers.vary ?? '').toLowerCase().includes('frrata-key'), `${v}: the header tree's answer does not vary by Frrata-Key`)
    const o = await get(`/${v}/openapi.json`)
    expect(o.status === 200 && JSON.parse(o.body).info?.version === v, `${v}/openapi.json answered ${o.status}`)
  }

  // S5a·6: policies, 2027-01 only. A cached copy carrying shop:<t>:settings (the tag a Settings or own-words save purges).
  const pa = await get(`/2027-01/k/${live}/policies`), pb = await get(`/2027-01/k/${live}/policies`)
  const privacy = (r) => JSON.parse(r.body).policies?.find((x) => x.kind === 'privacy')
  expect(pa.status === 200 && privacy(pa)?.words === 'own' && JSON.parse(pa.body).returns?.refundWorkingDays?.min === 5, `policies answered ${pa.status} ${pa.body.slice(0, 160)}`)
  expect(pb.headers['x-nextjs-cache'] === 'HIT', `second policies read was ${pb.headers['x-nextjs-cache']}, not a HIT`)
  const ptags = tagsOf(`2027-01/k/${live}/policies`)
  for (const t of [`skey:${hex(live)}`, `shop:${tenant}`, `shop:${tenant}:settings`]) expect(ptags.includes(t), `the policies copy lacks ${t} (tags: ${ptags || 'none'})`)
  expect(!ptags.includes(`shop:${tenant}:catalogue`), `the policies copy carries the catalogue's tag (tags: ${ptags})`)
  const t26 = await get(`/2026-12/k/${live}/policies`)
  expect(t26.status === 404, `2026-12 answered policies: ${t26.status}`)
  console.log(`2026-12/k/<key>/policies: ${t26.status}, ${t26.headers['content-type']}, ${t26.body.slice(0, 40).replace(/\s+/g, ' ')}`)
  expect((await get(`/2027-01/k/${test}/policies`)).headers['cache-control']?.includes('no-store'), 'a test key’s policies was not private, no-store')
  const ka = await get(`/2027-01/k/${live}/collections`), kb = await get(`/2027-01/k/${live}/collections`)
  expect(ka.status === 200 && kb.headers['x-nextjs-cache'] === 'HIT', `the catalogue copy (collections) answered ${ka.status}, then ${kb.headers['x-nextjs-cache']}`)
  if (AUTH_PORT && CONSOLE) {
    const saved = await asOwner('app/(console)/console/settings/actions.ts', 'savePolicyPages', [tenant, [{ kind: 'privacy', body: '# Ours\n\nPrivacy, saved through Settings.' }]])
    expect(saved.status === 200 && /"ok":true/.test(saved.body), `savePolicyPages as the owner answered ${saved.status} ${saved.body.slice(0, 200)}`)
    const [row] = await su`select body from shop_policies where tenant_id = ${tenant} and kind = 'privacy'`
    expect(row?.body === '# Ours\n\nPrivacy, saved through Settings.', `the save did not write the words (${row?.body})`)
    const pc = await get(`/2027-01/k/${live}/policies`)
    expect(pc.headers['x-nextjs-cache'] !== 'HIT' && privacy(pc)?.sections?.[0]?.heading === 'Ours', `after the save the policies read was ${pc.headers['x-nextjs-cache']} with ${JSON.stringify(privacy(pc)?.sections).slice(0, 120)}`)
    const kc = await get(`/2027-01/k/${live}/collections`)
    expect(kc.headers['x-nextjs-cache'] === 'HIT', `after the save the catalogue copy was ${kc.headers['x-nextjs-cache']}: the save purged more than settings`)
    // The shop copy carries shop:<t>:settings too: the save made it fresh (read again here, so the period check below
    // starts from a copy made after the save).
    const sc = await Promise.all(VERSIONS.map((v) => get(`/${v}/k/${live}/shop`)))
    expect(sc.every((x) => x.headers['x-nextjs-cache'] !== 'HIT'), `after the save a shop copy was still ${sc.map((x) => x.headers['x-nextjs-cache'])}`)
    console.log(`after savePolicyPages: policies ${pc.headers['x-nextjs-cache']} (new words), shop ${sc.map((x) => x.headers['x-nextjs-cache']).join('/')}, collections ${kc.headers['x-nextjs-cache']}`)
  } else console.log('api-isr: the save step skipped (set AUTH_PORT and CONSOLE_HOST, on a build made for them)')
  try { if (fake) process.kill(-fake.pid, 'SIGTERM') } catch { /* gone */ }

  const unknown = await get(`/2026-12/k/${newKey('frs_pub_')}/shop`)
  expect(unknown.status === 404 && unknown.body === '{"error":"not_found"}', `an unknown key answered ${unknown.status} ${unknown.body.slice(0, 60)}`)
  expect((await get(`/2026-12/k/frs_pub_short/shop`)).status === 404, 'a bad shape did not 404')
  expect((await get(`/2026-12/k/${live}/shop`, 'app.frrata.test')).status === 404, 'the console host answered a versioned path')
  expect((await get(`/api/storefront/2026-12/k/${live}/shop`, `isr${tag}.in`)).status === 404, 'a shop host reached the API handlers')
  // The hour holds (impact review 2026-11-15): a cache read inside a cached route lowers the route's period to that
  // cache's own. 65 s later the copy must still be fresh (HIT), not stale (STALE: the 60 s shop loaders won).
  if (process.env.PERIOD === '1') {
    await new Promise((r) => setTimeout(r, 65_000))
    for (const v of VERSIONS) {
      const c = await get(`/${v}/k/${live}/shop`)
      expect(c.headers['x-nextjs-cache'] === 'HIT', `${v}: 65 s later the live copy was ${c.headers['x-nextjs-cache']}: its period is not the hour`)
      const cc = await get(`/${v}/k/${live}/content`)
      expect(cc.headers['x-nextjs-cache'] === 'HIT', `${v}: 65 s later the content copy was ${cc.headers['x-nextjs-cache']}: its period is not the hour`)
    }
    const pp = await get(`/2027-01/k/${live}/policies`)
    expect(pp.headers['x-nextjs-cache'] === 'HIT', `65 s later the policies copy was ${pp.headers['x-nextjs-cache']}: its period is not the hour`)
  }
} finally {
  await su`delete from storefront_keys where tenant_id = ${tenant}`
  await su`delete from members where tenant_id = ${tenant}`
  await su`delete from shop_policies where tenant_id = ${tenant}`
  await su`update shop_settings set site_origin = null, site_domain_id = null where tenant_id = ${tenant}`
  await su.end()
  // npx starts next-server as a child: end the whole group (frata-gotchas: pkill misses the child).
  try { process.kill(-server.pid, 'SIGTERM') } catch { /* already gone */ }
}
if (problems.length) { for (const p of problems) console.error(`FAIL ${p}`); process.exit(1) }
console.log(`api-isr — ${VERSIONS.join(', ')}: live answers are cached copies tagged skey:<hex> and shop:<tenant>; test and build-key answers never cached, the header tree with no CORS; refusals one 404`)
process.exit(0)
