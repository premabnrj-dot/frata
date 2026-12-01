// =============================================================================
// FLOW: the sign-in checked on our side (speed plan 1·3, owner call 2; security review 2026-11-29 H1, M1, M2).
// The fake auth signs ES256 and publishes its key, and every session is a real auth.sessions row, so by default the
// app asks Supabase nothing and a dead session is refused by its own check (app_access_for_v2); with
// AUTH_LOCAL_CLAIMS=off (the rollback) Supabase is asked as well. Runs, and must pass, both ways:
//   sign in with the emailed code; the Auth calls one console request costs (0 with the flag on); sign out, then the
//   old token replayed on /console, /start, /handover and /join is signed out; a banned and a deleted user are
//   refused on the same live session; staff lose Admin and a support visit once their session is gone, with the
//   passkeys-off switch on too; a partner's step-up opens the workspace only while the session lives.
// Guards: an Access read with no session, a support visit riding the passkeys-off switch past a sign-out, getUser
// left on the claims path (Auth calls > 0 with the flag on), a sign-out the fake never recorded.
// =============================================================================
import assert from 'node:assert/strict'
import { CONSOLE, USERS, authCalls, partnerOn, signedIn } from '../lib.mjs'

const LOCAL = !['off', 'false', '0'].includes((process.env.AUTH_LOCAL_CLAIMS ?? '').trim().toLowerCase())
const KESAR = 'd7342b03-4f9e-45db-b5e0-3760967cb3c7'
const PT = 'dddddddd-0000-4000-8000-000000000103'
const SIGNED_OUT = 'Sign in to continue'

export default {
  name: 'session-live',
  async run(t) {
    const { db } = t
    const O = USERS.owner, M = USERS.frata, P = USERS.partner
    const open = async (ctx) => { const p = await ctx.newPage(); p.setDefaultTimeout(15_000); p.on('pageerror', (e) => t.errors.push(e.message)); return p }
    /** The console's answer to this context, by its document (no browser, no prefetches): signed in or out. */
    const consoleSays = async (ctx, path = '/console') => {
      const r = await ctx.request.get(CONSOLE + path, { maxRedirects: 0 })
      const html = await r.text()
      if (r.status() >= 300 && r.status() < 400) return /\/login|\/partner\/sign-in/.test(r.headers().location ?? '') ? 'signed out' : `redirect ${r.headers().location}`
      if (html.includes(SIGNED_OUT)) return 'signed out'
      if (html.includes('No store on this account')) return 'no store'
      return html.includes('Kesar Studio') ? 'signed in' : `status ${r.status()}, ${html.length} bytes`
    }
    await db`insert into tenants (id, slug, name) values (${PT}, 'session-live', 'Session Live') on conflict (id) do nothing`
    await db`insert into shop_settings (tenant_id, pickup_pincode) values (${PT}, '452009') on conflict (tenant_id) do nothing`
    await db`delete from platform_switches where key = 'passkeys_off'`
    try {
      let codeCtx
      await t.step('sign in with the emailed code: the fake writes the session row the app then checks', async () => {
        codeCtx = await t.browser.newContext({ viewport: { width: 1280, height: 900 } })
        const p = await open(codeCtx)
        const before = (await db`select count(*)::int n from auth.sessions where user_id = ${O.id}`)[0].n
        await p.goto(CONSOLE + '/login')
        await p.getByLabel('Your email').fill(O.email)
        await p.getByRole('button', { name: 'Email me a sign-in code' }).click()
        for (const [i, d] of [...'246810'].entries()) await p.getByLabel(`Digit ${i + 1}`).fill(d)
        await p.waitForURL(/\/console$/)
        await p.getByRole('link', { name: 'Orders' }).first().waitFor()
        assert.equal((await db`select count(*)::int n from auth.sessions where user_id = ${O.id}`)[0].n, before + 1, 'the sign-in made one session row')
        assert.equal(await consoleSays(codeCtx), 'signed in')
      })

      await t.step(`Auth calls per console request (AUTH_LOCAL_CLAIMS ${LOCAL ? 'on' : 'off'})`, async () => {
        await codeCtx.request.get(CONSOLE + '/console') // the key set, fetched once per process and kept 10 minutes
        await authCalls({ reset: true })
        const N = 5
        for (let i = 0; i < N; i++) assert.equal(await consoleSays(codeCtx), 'signed in')
        const c = await authCalls()
        const user = c['/auth/v1/user'] ?? 0, all = Object.values(c).reduce((a, b) => a + b, 0)
        // A page load with the sidebar's prefetches (the lab saw ~24 Auth calls on Home with HS256).
        await authCalls({ reset: true })
        const p = await open(codeCtx)
        await p.goto(CONSOLE + '/console', { waitUntil: 'networkidle' })
        const load = Object.values(await authCalls()).reduce((a, b) => a + b, 0)
        await p.close()
        if (LOCAL) { assert.equal(all, 0, `with the flag on a console request asks Auth nothing (${JSON.stringify(c)})`); assert.equal(load, 0, 'nor does a page load') }
        else assert.equal(user, N, 'with the flag off each request asks Supabase once (getUser), not twice')
        return `${all / N} Auth calls per request, ${load} per page load with prefetches`
      })

      await t.step('sign out; the old token replayed is signed out on /console, /start, /handover and /join', async () => {
        const cookie = (await codeCtx.cookies()).find((c) => c.name === 'sb-localhost-auth-token')
        assert.ok(cookie, 'a session cookie')
        const sid = JSON.parse(Buffer.from(JSON.parse(Buffer.from(cookie.value.replace(/^base64-/, ''), 'base64url').toString()).access_token.split('.')[1], 'base64url').toString()).session_id
        const p = await open(codeCtx)
        await p.goto(CONSOLE + '/console')
        await p.locator('button:visible', { hasText: 'Sign out' }).first().click()
        await p.waitForURL(/\/login/)
        assert.equal((await db`select count(*)::int n from auth.sessions where id = ${sid}`)[0].n, 0, 'sign-out deleted the session row')
        const replay = await t.browser.newContext()
        try {
          await replay.addCookies([{ ...cookie, domain: 'localhost', path: '/' }])
          assert.equal(await consoleSays(replay), 'signed out', '/console')
          const q = await open(replay)
          await q.goto(CONSOLE + '/handover'); await q.getByText('Sign in to see your store').waitFor()
          await q.goto(CONSOLE + '/join'); await q.getByText('Sign in to see your invite').waitFor()
          // /start asks a signed-out person for their email (requireUser refused): creating a shop needs a live session.
          await q.goto(CONSOLE + '/start')
          await q.getByLabel('Brand name').fill('Replay Shop')
          await q.getByText('Available', { exact: true }).waitFor()
          await q.getByRole('button', { name: 'Use this name' }).click()
          await q.getByLabel('Email', { exact: true }).waitFor()
        } finally { await replay.close() }
      })

      await t.step('a banned user, then a deleted one, is refused on the same live session', async () => {
        const ctx = await signedIn(t.browser, 'owner')
        try {
          assert.equal(await consoleSays(ctx), 'signed in')
          await db`update auth.users set banned_until = now() + interval '1 day' where id = ${O.id}`
          assert.equal(await consoleSays(ctx), 'signed out', 'banned')
          await db`update auth.users set banned_until = now() - interval '1 second' where id = ${O.id}`
          assert.equal(await consoleSays(ctx), 'signed in', 'the ban ended')
          await db`update auth.users set deleted_at = now() where id = ${O.id}`
          assert.equal(await consoleSays(ctx), 'signed out', 'deleted')
        } finally {
          await db`update auth.users set banned_until = null, deleted_at = null where id = ${O.id}`
          await ctx.close()
        }
      })

      await t.step('staff: Admin and a support visit end with the session, passkeys-off switch on or off', async () => {
        await db`insert into platform_staff (user_id, email, role) values (${M.id}, ${M.email}, 'admin') on conflict (user_id) do nothing`
        await db`insert into support_sessions (tenant_id, staff_user_id, staff_email, reason, expires_at) values (${KESAR}, ${M.id}, ${M.email}, 'setup_help', now() + interval '30 minutes')`
        for (const off of [false, true]) {
          if (off) await db`insert into platform_switches (key, until, set_by, reason) values ('passkeys_off', now() + interval '1 hour', 'e2e', 'session-live')`
          // With the switch on, no step-up cookie at all: the switch counts the check as made, only while the session lives.
          const ctx = await signedIn(t.browser, 'frata', { passkey: !off })
          try {
            const p = await open(ctx)
            await p.goto(CONSOLE + '/admin'); await p.getByRole('link', { name: 'Merchants' }).first().waitFor()
            const access = await db`select app_access_for_v2(${M.id}::uuid, ${ctx.frrataSession}::uuid, null, null) a`
            assert.ok(access[0].a?.memberships.some((m) => m.tenantId === KESAR) || !off, 'the support visit counts with the switch on')
            assert.equal(await consoleSays(ctx), 'signed in')
            await db`delete from auth.sessions where id = ${ctx.frrataSession}` // signed out elsewhere, or revoked
            await p.goto(CONSOLE + '/admin'); await p.getByText('Frrata Admin is for Frrata staff').waitFor()
            assert.equal(await p.getByRole('link', { name: 'Merchants' }).count(), 0, `no Admin once the session is gone (switch ${off ? 'on' : 'off'})`)
            assert.equal(await consoleSays(ctx), 'signed out', `no support visit once the session is gone (switch ${off ? 'on' : 'off'})`)
          } finally { await ctx.close() }
        }
      })

      await t.step('sign out on a session already dead: the step-up goes and the support visit ends, audited, then /login', async () => {
        await db`delete from platform_switches where key = 'passkeys_off'`
        await db`update support_sessions set ended_at = coalesce(ended_at, now()) where staff_user_id = ${M.id}`
        const [visit] = await db`insert into support_sessions (tenant_id, staff_user_id, staff_email, reason, expires_at) values (${KESAR}, ${M.id}, ${M.email}, 'setup_help', now() + interval '30 minutes') returning id`
        const ctx = await signedIn(t.browser, 'frata')
        try {
          const p = await open(ctx)
          await p.goto(CONSOLE + '/admin'); await p.getByRole('link', { name: 'Merchants' }).first().waitFor()
          await db`delete from auth.sessions where id = ${ctx.frrataSession}` // revoked while the page is open
          await p.locator('button:visible', { hasText: 'Sign out' }).first().click()
          await p.waitForURL(/\/login/)
          const [v] = await db`select ended_at from support_sessions where id = ${visit.id}`
          assert.ok(v.ended_at, 'the visit ended')
          assert.equal((await db`select count(*)::int n from staff_stepups where session_id = ${ctx.frrataSession}`)[0].n, 0, 'the step-up went')
          assert.equal((await db`select count(*)::int n from audit_events where support_session_id = ${visit.id} and action = 'support.end'`)[0].n, 1, 'one support.end row')
          assert.ok(!(await ctx.cookies()).some((c) => c.name === 'frrata_staff' && c.value), 'the step-up cookie is cleared')
        } finally { await ctx.close() }
      })

      await t.step('a partner\'s step-up opens the workspace only while the session lives', async () => {
        await db`insert into auth.users (id, email, email_confirmed_at) values (${P.id}, ${P.email}, now()) on conflict (id) do nothing`
        await partnerOn(db, PT, P)
        const ctx = await signedIn(t.browser, 'partner')
        try {
          const p = await open(ctx)
          await p.goto(CONSOLE + '/partner'); await p.getByText('Session Live').first().waitFor({ state: 'attached' }) // the client, in the switcher
          await db`delete from auth.sessions where id = ${ctx.frrataSession}`
          await p.goto(CONSOLE + '/partner'); await p.getByText('You’ve been signed out').waitFor()
          assert.equal(await p.getByText('Session Live').count(), 0, 'no client once the session is gone')
        } finally { await ctx.close() }
      })
    } finally {
      await db`delete from platform_switches where key = 'passkeys_off'`
      await db`update support_sessions set ended_at = coalesce(ended_at, now()) where staff_user_id = ${M.id}`
      await db`update auth.users set banned_until = null, deleted_at = null where id = ${O.id}`
      // Pia is shared with later flows: leave her no extra store (as 100-passkeys-off).
      await db`delete from members where tenant_id = ${PT}`
      await db`delete from partner_links where tenant_id = ${PT}`
    }
  },
}
