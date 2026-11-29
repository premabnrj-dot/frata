// =============================================================================
// FLOW: Staff passkeys (docs/specs/2026-11-12-staff-passkeys.md; mockup https://claude.ai/artifact/Xng3BV15YZpDQi9MoYLGsZ).
// The real check, with Chromium's virtual authenticator (no switch in the app): a staff member with no passkey asks,
// the owner's SQL break-glass approves, they add a passkey on that browser and Admin opens. A second admin asks; the
// first approves from Staff by typing the code (confirming with her own passkey first); the second adds a passkey.
// Removing it sends the second admin back to the gate. The route answers only on the console host and origin; sign-out
// ends the step-up. Phone: no sideways scroll on the gate.
// =============================================================================
import assert from 'node:assert/strict'
import { generateKeyPairSync, randomBytes } from 'node:crypto'
import { CONSOLE, SHOP, USERS, expectToast, signedIn, until } from '../lib.mjs'

/** A page with its own virtual platform authenticator (user verification on, resident keys, auto presence). */
async function withAuthenticator(t, who, opts = {}) {
  const ctx = await signedIn(t.browser, who, { passkey: false, viewport: { width: 1280, height: 900 }, ...opts })
  const p = await ctx.newPage()
  p.setDefaultTimeout(15_000)
  p.on('pageerror', (e) => t.errors.push(e.message))
  const cdp = await ctx.newCDPSession(p)
  await cdp.send('WebAuthn.enable')
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } })
  return { ctx, p, cdp, authenticatorId }
}
/** A passkey the device holds for this site and person but Frrata never recorded (an earlier try that did not finish):
 *  the first production sign-up hit it (2026-11-12). The check must name the recorded ones, so this one is never used. */
async function addStrayPasskey(a) {
  const privateKey = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64')
  await a.cdp.send('WebAuthn.addCredential', { authenticatorId: a.authenticatorId, credential: {
    credentialId: randomBytes(32).toString('base64'), isResidentCredential: true, rpId: new URL(CONSOLE).hostname, privateKey,
    userHandle: randomBytes(16).toString('base64'), signCount: 0 } }) // its own handle: the virtual authenticator keeps one per person
}

export default {
  name: 'staff-passkeys',
  async run(t) {
    const { db } = t
    const F = USERS.frata, O = USERS.owner
    await db`insert into platform_staff (user_id, email, role) values (${F.id}, ${F.email}, 'admin') on conflict (user_id) do update set role = 'admin'`
    await db`delete from staff_passkeys where user_id in (${F.id}, ${O.id})`
    let riya, meeraCode
    try {
      const meera = await withAuthenticator(t, 'frata')

      await t.step('No passkey: Admin shows only the ask screen; Send request waits for another master admin (no code to read)', async () => {
        await meera.p.goto(CONSOLE + '/admin/merchants')
        await meera.p.getByRole('heading', { name: 'Ask another master admin for your first passkey' }).waitFor()
        assert.equal(await meera.p.getByRole('link', { name: 'Merchants' }).count(), 0, 'no Admin page behind the gate')
        await meera.p.getByRole('button', { name: 'Send request' }).click()
        await meera.p.getByRole('heading', { name: 'Waiting for another master admin' }).waitFor()
        assert.equal(await meera.p.locator('[data-code]').count(), 0, 'nothing to read aloud')
        await meera.p.screenshot({ path: t.out('ask') })
      })

      await t.step('The owner\'s break-glass allows with a code the owner chooses; she types it, saves a passkey, Admin opens', async () => {
        await assert.rejects(db`select app_staff_bootstrap(${F.email}, '12') as r`, /six_digits/)
        const [{ r }] = await db`select app_staff_bootstrap(${F.email}, '135 790') as r`
        assert.match(r, /allowed/)
        await meera.p.getByLabel('Code from a master admin').fill('135790')
        await meera.p.getByRole('button', { name: 'Save passkey' }).click()
        await meera.p.getByRole('link', { name: 'Merchants' }).first().waitFor({ timeout: 15_000 })
        await addStrayPasskey(meera)
        const [k] = await db`select count(*)::int n from staff_passkeys where user_id = ${F.id}`
        assert.equal(k.n, 1)
        const [a] = await db`select count(*)::int n from audit_events where actor_user_id = ${F.id} and action in ('staff.passkey.bootstrap', 'staff.passkey.add', 'staff.passkey.confirm')`
        assert.ok(a.n >= 3, 'bootstrap, add and confirm audited')
      })

      await t.step('A second admin asks; Meera presses Allow passkey in Staff (her passkey first) and reads the code shown', async () => {
        await db`insert into platform_staff (user_id, email, role) values (${O.id}, ${O.email}, 'admin') on conflict (user_id) do update set role = 'admin'`
        riya = await withAuthenticator(t, 'owner')
        await riya.p.goto(CONSOLE + '/admin')
        await riya.p.getByRole('button', { name: 'Send request' }).click()
        await riya.p.getByRole('heading', { name: 'Waiting for another master admin' }).waitFor()
        await meera.p.goto(CONSOLE + '/admin/staff')
        await meera.p.getByText('Asked for a new passkey').first().waitFor()
        await meera.p.getByRole('button', { name: 'Allow passkey' }).click()
        const code = await meera.p.locator('[data-code]').getAttribute('data-code', { timeout: 15_000 })
        assert.match(code, /^\d{6}$/)
        await meera.p.screenshot({ path: t.out('staff') })
        meeraCode = code
      })

      await t.step('The second admin types the code on her own browser (it counts there only), saves a passkey, Admin opens', async () => {
        await riya.p.getByLabel('Code from a master admin').fill(meeraCode === '000000' ? '111111' : '000000')
        await riya.p.getByRole('button', { name: 'Save passkey' }).click()
        await expectToast(riya.p, /doesn’t match/)
        await riya.p.getByLabel('Code from a master admin').fill(meeraCode)
        await riya.p.getByRole('button', { name: 'Save passkey' }).click()
        await riya.p.getByRole('link', { name: 'Merchants' }).first().waitFor({ timeout: 15_000 })
        await until(async () => (await db`select 1 from staff_enrolment_requests where user_id = ${O.id} and approved_by = ${F.id} and used_at is not null`).length > 0, 10_000)
      })

      await t.step('Every approval and new passkey emailed the person and every admin (rows written with the change)', async () => {
        const rows = await db`select to_email, kind from staff_notices where about = ${O.email} order by created_at`
        assert.ok(rows.some((r) => r.kind === 'request_approved' && r.to_email === F.email), 'the approver (an admin) is told')
        assert.ok(rows.some((r) => r.kind === 'request_approved' && r.to_email === O.email), 'the person is told')
        assert.ok(rows.some((r) => r.kind === 'passkey_added' && r.to_email === F.email), 'a new passkey reaches the admins')
      })

      await t.step('A second device confirms first; a confirmation older than 5 minutes is refused for staff changes', async () => {
        await meera.p.goto(CONSOLE + '/admin/staff')
        await meera.p.getByRole('button', { name: 'Add a passkey' }).click()
        await meera.p.getByLabel('Name').fill('Meera phone')
        await meera.p.getByRole('button', { name: 'Confirm with passkey and add' }).click()
        await until(async () => (await db`select count(*)::int n from staff_passkeys where user_id = ${F.id}`)[0].n === 2, 10_000)
        // Adding ends with a fresh check that replaces this session's step-up; wait for the form to close (that check is
        // done) before going on, or the next page load can cancel its reply and leave the browser with the old cookie.
        await meera.p.getByRole('button', { name: 'Add a passkey' }).waitFor()
        await meera.p.getByText('Meera phone').first().waitFor()
        // A stale step-up (made 10 minutes ago) cannot add staff; the form's own passkey prompt makes it fresh again.
        await db`update staff_stepups set created_at = now() - interval '10 minutes' where user_id = ${F.id} and session_id = ${meera.ctx.frrataSession}`
        const cookie = (await meera.ctx.cookies(CONSOLE)).map((c) => `${c.name}=${c.value}`).join('; ')
        const stale = await fetch(CONSOLE + '/admin/passkey', { method: 'POST', redirect: 'manual', headers: { cookie, origin: CONSOLE, 'content-type': 'application/json' }, body: JSON.stringify({ op: 'remove', passkeyId: '00000000-0000-4000-8000-000000000000' }) })
        assert.equal(stale.status, 409)
        assert.match((await stale.json()).error, /Confirm with your passkey first/)
        await db`insert into auth.users (id, email, email_confirmed_at) values (${USERS.accountant.id}, ${USERS.accountant.email}, now()) on conflict (id) do nothing`.catch(() => {})
        await meera.p.goto(CONSOLE + '/admin/staff')
        await meera.p.getByRole('button', { name: 'Add staff' }).click()
        const add = meera.p.getByRole('dialog', { name: 'Add staff' })
        await add.getByLabel('Email').fill(USERS.accountant.email)
        await add.getByRole('button', { name: 'Add staff' }).click()
        await until(async () => (await db`select 1 from platform_staff where email = ${USERS.accountant.email}`).length > 0, 10_000)
        // One person in view beside the list (Neel N4): open them, then Remove.
        await meera.p.getByRole('link', { name: USERS.accountant.email }).click()
        await meera.p.getByRole('button', { name: `Remove ${USERS.accountant.email}` }).click()
        await until(async () => (await db`select 1 from platform_staff where email = ${USERS.accountant.email}`).length === 0, 10_000)
        const mail = await db`select kind from staff_notices where about = ${USERS.accountant.email}`
        assert.ok(mail.some((r) => r.kind === 'staff_added') && mail.some((r) => r.kind === 'staff_removed'), 'adding and removing staff emailed the admins')
      })

      await t.step('Passkeys may be asked for on Admin only: /admin allows this origin, the console allows none', async () => {
        const h = async (path) => (await fetch(CONSOLE + path, { redirect: 'manual' })).headers.get('permissions-policy') ?? ''
        assert.match(await h('/admin'), /publickey-credentials-get=\(self\)/)
        assert.match(await h('/console'), /publickey-credentials-get=\(\)/)
        assert.match(await h('/login'), /publickey-credentials-create=\(\)/)
        // Partner people (T1b): the workspace, its sign-in and the join page allow this origin; the console never.
        assert.match(await h('/partner'), /publickey-credentials-get=\(self\)/)
        assert.match(await h('/partner/sign-in'), /publickey-credentials-create=\(self\)/)
        assert.match(await h('/join'), /publickey-credentials-create=\(self\)/)
      })

      await t.step('Removing her passkey sends her back to the gate', async () => {
        await meera.p.goto(CONSOLE + `/admin/staff?id=${O.id}`)
        const [{ name: riyaKey }] = await db`select name from staff_passkeys where user_id = ${O.id} order by created_at limit 1`
        await meera.p.getByRole('button', { name: `Remove ${riyaKey}` }).click()
        await meera.p.getByRole('button', { name: 'Confirm with passkey and remove' }).click()
        await until(async () => (await db`select 1 from staff_passkeys where user_id = ${O.id}`).length === 0, 10_000)
        await riya.p.goto(CONSOLE + '/admin/merchants')
        await riya.p.getByRole('heading', { name: 'Ask another master admin for your first passkey' }).waitFor()
      })

      await t.step('The passkey route answers on the console host and origin only', async () => {
        const fromShop = await meera.p.evaluate(async (shop) => (await fetch(shop + '/admin/passkey', { method: 'POST', body: '{"op":"confirm-options"}' }).catch(() => ({ status: 0 }))).status, SHOP)
        assert.ok(fromShop === 0 || fromShop === 403 || fromShop === 404, `a shop host answered ${fromShop}`)
        // Signed in as Meera (her cookies), from another origin: refused before anything is read.
        const cookie = (await meera.ctx.cookies(CONSOLE)).map((c) => `${c.name}=${c.value}`).join('; ')
        const forged = await fetch(CONSOLE + '/admin/passkey', { method: 'POST', redirect: 'manual', headers: { cookie, origin: 'https://evil.test', 'content-type': 'application/json' }, body: '{"op":"confirm-options"}' })
        assert.equal(forged.status, 403)
        const same = await fetch(CONSOLE + '/admin/passkey', { method: 'POST', redirect: 'manual', headers: { cookie, origin: CONSOLE, 'content-type': 'application/json' }, body: '{"op":"confirm-options"}' })
        assert.equal(same.status, 200, 'the same request from the console origin is answered')
        const big = await fetch(CONSOLE + '/admin/passkey', { method: 'POST', redirect: 'manual', headers: { cookie, origin: CONSOLE, 'content-type': 'application/json' }, body: JSON.stringify({ op: 'confirm-options', name: 'x'.repeat(20_000) }) })
        assert.equal(big.status, 413)
      })

      await t.step('Passkeys, simpler P1: one staff passkey opens the partner workspace too (one way)', async () => {
        const [{ id: pid }] = await db`insert into partners (user_id, email, name, phone, city, brands_now, terms_version, agreed_at, approved_at)
          values (${F.id}, ${F.email}, 'Meera Partners', '919800000175', 'Pune', '0', 1, now(), now()) returning id`
        await db`insert into partner_members (partner_id, user_id, email, role, accepted_at) values (${pid}, ${F.id}, ${F.email}, 'owner', now())`
        await meera.p.goto(CONSOLE + '/partner')
        await meera.p.getByRole('heading', { name: 'Confirm it’s you' }).waitFor()
        await meera.p.getByRole('button', { name: 'No passkey here?' }).click()
        await meera.p.getByRole('list', { name: 'Your passkeys' }).getByText('Staff', { exact: true }).first().waitFor()
        await meera.p.screenshot({ path: t.out('partner-staff-list') })
        await meera.p.getByRole('button', { name: 'Use another device' }).click()
        await until(async () => (await db`select count(*)::int n from partner_stepups where user_id = ${F.id} and staff_stepup_id is not null and passkey_id is null`)[0].n === 1, 15_000)
        await meera.p.getByRole('heading', { name: 'Confirm it’s you' }).waitFor({ state: 'detached', timeout: 15_000 })
        assert.equal((await db`select count(*)::int n from partner_passkeys where user_id = ${F.id}`)[0].n, 0, 'no partner passkey was needed')
      })

      await t.step('Sign-out ends the step-up; phone width: the gate fits', async () => {
        const before = (await db`select count(*)::int n from staff_stepups where user_id = ${F.id}`)[0].n
        assert.ok(before >= 1)
        await meera.p.goto(CONSOLE + '/admin')
        await meera.p.getByRole('button', { name: /Sign out|Account/ }).first().click().catch(() => {})
        await meera.p.getByRole('button', { name: 'Sign out' }).first().click()
        await until(async () => (await db`select count(*)::int n from staff_stepups where user_id = ${F.id} and session_id = ${meera.ctx.frrataSession}`)[0].n === 0, 10_000)
        const phone = await withAuthenticator(t, 'frata', { viewport: { width: 390, height: 844 } })
        await phone.p.goto(CONSOLE + '/admin')
        await phone.p.getByRole('heading', { name: 'Confirm it’s you' }).waitFor()
        assert.ok(await phone.p.evaluate(() => document.documentElement.scrollWidth <= 390))
        await phone.p.screenshot({ path: t.out('phone') })
        // Passkeys, simpler P0: the same every-day screens as the partner gate, then the ask flow and back.
        await phone.p.getByRole('button', { name: 'No passkey here?' }).click()
        await phone.p.getByRole('heading', { name: 'No passkey on this browser' }).waitFor()
        assert.ok(await phone.p.evaluate(() => document.documentElement.scrollWidth <= 390))
        await phone.p.screenshot({ path: t.out('no-passkey-here') })
        await phone.p.getByRole('button', { name: 'Ask for a new passkey' }).click()
        await phone.p.getByRole('heading', { name: 'Ask another master admin for a new passkey' }).waitFor()
        await phone.p.getByRole('button', { name: 'Use my passkey' }).click()
        await phone.p.getByRole('heading', { name: 'Confirm it’s you' }).waitFor()
        assert.equal(await phone.p.evaluate(() => document.activeElement?.tagName), 'H1', 'back from the ask flow, focus is on the heading')
      })
    } finally {
      // The test partner and every row that points at it (credits, billing, members…: many tables, more to come), in a
      // few passes so rows that point at each other go in any order. The throwaway e2e database only.
      await db.unsafe(`do $$ declare p uuid; r record; pass int; begin
        for p in select id from partners where user_id = '${F.id}' and name = 'Meera Partners' loop
          for pass in 1..4 loop
            for r in select c.conrelid::regclass as t, a.attname as col from pg_constraint c
                       join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any(c.conkey)
                      where c.contype = 'f' and c.confrelid = 'partners'::regclass loop
              begin execute format('delete from %s where %I = $1', r.t, r.col) using p; exception when foreign_key_violation then null; end;
            end loop;
          end loop;
          delete from partners where id = p;
        end loop; end $$`)
      await db`delete from platform_staff where user_id in (${O.id}, ${USERS.accountant.id})`
      await db`delete from staff_passkeys where user_id = ${F.id}`
    }
  },
}
