// =============================================================================
// FLOW: site-preview — STUDIO'S PREVIEW CARD (V2a 1·10; plan docs/plans/2026-11-24-v2a-builds-and-previews.md § Pilot
// re-cut; workbench mockup docs/mockups/2026-11-22-studio-workbench.html screen 1: the preview bar's tag and "Open preview in
// a new tab", the Versions rows, the Checks row). Seeded rows only: no GitHub, no Vercel, no build runs.
// Runs on the second `next start` (STUDIO_OPEN=partners, the database's studio_partners switch on) as the partner owner of a
// test store, and as a partner's Builder (read-only: the same card, no Build again, read as frata_builder).
// States, each drawn from the site's rows: no site (no card), not set up, queued and building (the grey "Building" chip),
// then ready while the page is open (the card's poll; "Preview ready" said), ready with its number and link (this site's
// own preview origin only, a new tab, no opener), another site's host (no link), failed / taking too long / cancelled
// with Build again and the last preview kept, checks passed and to fix (Checks rows with their count, Versions by number).
// Guards: the poll's answer and the page carry the verdict only as our words (never a code, a path or the site's text);
// another store's rows never show; a Builder has no Build again; axe at 1280 and 390; at 390 the bar is one row and the
// page never scrolls sideways. Uses the seeded `sites` team (0205): a second one would break 99-studio-pentest on one stack.
// Screenshots e2e/.out/site-preview-*.png.
// =============================================================================
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { PORTS, SITES_TEAM_SLUG, USERS, partnerOn, signedIn, until } from '../lib.mjs'

const KESAR = 'd7342b03-4f9e-45db-b5e0-3760967cb3c7'
const APP = `http://localhost:${PORTS.appPartners}`
const STUDIO = APP + '/partner/studio'
const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')
const audit = async (p) => {
  await p.addScriptTag({ content: AXE })
  return p.evaluate(async () => (await window.axe.run(document, { resultTypes: ['violations'] })).violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`))
}
const linkOf = (site) => `https://site-${site.slice(0, 8)}-git-studio-x-${SITES_TEAM_SLUG}.vercel.app`
const VERDICT = 'secretverdict' // a product handle (the site's text): read past by the card, never sent
const verdict = (speedOk) => ({ v: 1, items: [
  { id: 'answers', page: 'home', ok: true, status: 200 }, { id: 'answers', page: 'product', ok: true, status: 200, path: `/products/${VERDICT}` },
  { id: 'first_load', page: 'product', ok: speedOk, kb: speedOk ? 42 : 130 }, { id: 'own_scripts', page: 'scripts', ok: true },
  { id: 'no_cost', page: 'home', ok: true }, { id: 'no_key', page: 'home', ok: true }] })
const ago = (min) => new Date(Date.now() - min * 60_000)

export default {
  name: 'site-preview',
  async run(t) {
    const db = t.db, P = USERS.partner
    for (const u of [P, USERS.builder]) await db`insert into auth.users (id, email, email_confirmed_at) values (${u.id}, ${u.email}, now()) on conflict (id) do nothing`
    const store = async (slug, name) => {
      const [{ id }] = await db`insert into tenants (slug, name) values (${slug + Date.now().toString(36)}, ${name}) returning id`
      // Kesar's settings copied to the new store in one statement (the pool has two connections: no temp table).
      await db`insert into shop_settings select (jsonb_populate_record(null::shop_settings, to_jsonb(s) || jsonb_build_object('tenant_id', ${id}::text, 'published_at', null, 'logo_url', null))).*
        from shop_settings s where s.tenant_id = ${KESAR}`
      return id
    }
    const S = await store('e2e-sp-', 'Preview test')
    const B = await store('e2e-sp-b-', 'Other store')
    await db`insert into storefront_keys (tenant_id, kind, name, hash, prefix, created_by) values (${S}, 'public', 'Website sp', ${'d'.repeat(64)}, 'frs_pub_e2espv', ${USERS.owner.id})`
    await db`delete from platform_staff where user_id in ${db([P.id, USERS.builder.id])}`
    await partnerOn(db, S, P)
    const [{ id: PID }] = await db`select id from partners where user_id = ${P.id}`
    await db`insert into partner_credit_entries (partner_id, kind, credits, expires_at) values (${PID}, 'grant', 500, now() + interval '90 days')
      on conflict (partner_id) where kind = 'grant' and granted_by is null do update set credits = 500, expires_at = now() + interval '90 days'`
    await db`insert into fx_rates (day, rate_e4, source) values ((now() at time zone 'Asia/Kolkata')::date, 941997, 'manual') on conflict (day) do nothing`
    const day = (await db`select to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM-DD') as d`)[0].d
    await db`update studio_spend_days set measured_micro = 0, reserved_micro = 0 where day = ${day}`
    await db`delete from studio_spend_people where day = ${day} and user_id = ${P.id}`
    // The Builder: a partner's Builder, assigned to S.
    let [m] = await db`select id from partner_members where partner_id = ${PID} and user_id = ${USERS.builder.id} and removed_at is null`
    if (!m) [m] = await db`insert into partner_members (partner_id, user_id, email, role, accepted_at) values (${PID}, ${USERS.builder.id}, ${USERS.builder.email}, 'builder', now()) returning id`
    else await db`update partner_members set role = 'builder' where id = ${m.id}`
    await db`insert into members (tenant_id, user_id, role, partner_member_id) values (${S}, ${USERS.builder.id}, 'builder', ${m.id})
      on conflict (tenant_id, user_id) do update set role = excluded.role, partner_member_id = excluded.partner_member_id`
    await db`insert into partner_assignments (partner_member_id, tenant_id) values (${m.id}, ${S}) on conflict do nothing`
    await db`insert into platform_switches (key, until, set_by, reason) values ('studio_partners', null, 'e2e@frrata.test', 'e2e site preview') on conflict (key) do nothing`

    // The site and its builds, seeded as the database owner (no app role writes them).
    // The seeded frrata-sites team (0205), never a second `sites` row: 99-studio-pentest reads the one (security review, 2026-12-01).
    const [team] = await db`select id from host_teams where role = 'sites'`
    const addSite = async (tenant, registered) => (await db`insert into sites (tenant_id, host_team_id, created_by, repository_id, host_project_id)
      values (${tenant}, ${team.id}, gen_random_uuid(), ${registered ? Math.floor(Math.random() * 1e9) + 1 : null}, ${registered ? 'prj_e2e' + Math.random().toString(36).slice(2, 10) : null}) returning id`)[0].id
    let SITE = null
    const dep = async (site, tenant, min, o = {}) => {
      const sha = o.pushed === false ? null : 'a'.repeat(40)
      const readyAt = o.ready ? ago(min - 2) : null
      await db`insert into site_deployments (tenant_id, site_id, cause, branch, created_at, commit_sha, pushed_at, building_at, ready_at, failed_at, failed_code, canceled_at, url,
          checks_passed, checks, checks_version, checked_at)
        values (${tenant}, ${site}, 'agent', 'studio/e2e', ${ago(min)}, ${sha}, ${sha ? ago(min) : null}, ${o.building || o.ready || o.failed ? ago(min - 1) : null}, ${readyAt},
          ${o.failed ? ago(min - 2) : null}, ${o.failed ? 'build_failed' : null}, ${o.canceled ? ago(min - 2) : null}, ${o.url ?? null},
          ${o.checks === undefined ? null : o.checks}, ${o.checks === undefined ? null : db.json(verdict(o.checks))}, ${o.checks === undefined ? null : 1}, ${o.checks === undefined ? null : ago(min - 3)})`
    }
    const rows = async (list) => { await db`delete from site_deployments where site_id = ${SITE}`; for (const [min, o] of list) await dep(SITE, S, min, o) }

    const as = async (who, tenant, opts = {}) => {
      const c = await signedIn(t.browser, who, { viewport: { width: 1280, height: 860 }, reducedMotion: 'reduce', ...opts })
      await c.addCookies([{ name: 'frata_tenant', value: tenant, domain: 'localhost', path: '/' }])
      const p = await c.newPage(); p.setDefaultTimeout(15_000); p.on('pageerror', (e) => t.errors.push(e.message))
      return { c, p }
    }
    const cron = () => fetch(`${APP}/api/cron/studio`, { headers: { authorization: 'Bearer e2e-cron' } })
    const card = (p) => p.locator('[data-preview-card]')
    const pane = (p) => p.getByRole('main', { name: 'Preview' })
    const reload = async (p) => { await p.reload(); await p.getByRole('main', { name: 'Preview' }).waitFor() }
    const inspector = (p, name) => p.getByRole('tab', { name }).click()

    try {
      const owner = await as('partner', S)
      const p = owner.p
      await t.step('no site: the preview bar as before, no card', async () => {
        await p.goto(STUDIO)
        await p.getByText('Store preview').first().waitFor()
        assert.equal(await card(p).count(), 0)
      })

      SITE = await addSite(S, false)
      const LINK = linkOf(SITE)
      await t.step('a site with no repository yet: Not set up yet', async () => {
        await reload(p)
        await card(p).getByText('Not set up yet').waitFor()
        assert.equal(await pane(p).getByRole('link', { name: 'Open preview in a new tab' }).count(), 0)
        await p.screenshot({ path: 'e2e/.out/site-preview-1-not-set-up.png' })
      })

      await db`update sites set repository_id = 7300001, host_project_id = 'prj_e2esp1' where id = ${SITE}`
      await t.step('registered, nothing built: no card', async () => {
        await reload(p)
        assert.equal(await card(p).count(), 0)
      })

      await t.step('queued, then building', async () => {
        await rows([[1, { pushed: false }]])
        await reload(p)
        await card(p).getByText('Building', { exact: true }).waitFor()
        assert.equal(await card(p).getByText(/min|Queued/).count(), 0, 'a time estimate or a second chip in the bar')
        await p.screenshot({ path: 'e2e/.out/site-preview-2-queued.png' })
        await rows([[3, { building: true }]])
        await reload(p)
        await card(p).getByText('Building', { exact: true }).waitFor()
        await p.screenshot({ path: 'e2e/.out/site-preview-3-building.png' })
      })

      await t.step('the build finishes while the page is open: the card follows by itself, with its link', async () => {
        await db`update site_deployments set building_at = now() - interval '1 minute', ready_at = now(), url = ${LINK},
          checks_passed = true, checks = ${db.json(verdict(true))}, checks_version = 1, checked_at = now() where site_id = ${SITE}`
        await card(p).getByText('Preview · v1', { exact: true }).waitFor({ timeout: 30_000 })
        assert.equal(await card(p).getByText('Building', { exact: true }).count(), 0)
        await p.locator('[role="status"]').filter({ hasText: 'Preview ready' }).waitFor()
        const open = pane(p).getByRole('link', { name: 'Open preview in a new tab' })
        assert.equal(await open.getAttribute('href'), LINK)
        assert.equal(await open.getAttribute('target'), '_blank')
        assert.match((await open.getAttribute('rel')) ?? '', /noopener/)
        assert.equal(await card(p).locator(':scope > *').count(), 2, 'the bar draws the tag and the link only')
        await p.screenshot({ path: 'e2e/.out/site-preview-4-ready.png' })
      })

      await t.step('Checks and Versions: passed; the build listed', async () => {
        const insp = p.getByRole('complementary', { name: 'Inspector' })
        await inspector(p, 'Checks')
        await insp.getByText('Checks on v1', { exact: true }).waitFor()
        await insp.getByText('Passed', { exact: true }).waitFor()
        assert.equal(await insp.locator('[data-check="ok"]').count(), 5, 'one row a check')
        await insp.locator('[data-check]').filter({ hasText: 'Phone speed' }).getByText('42 kB first load · passes').waitFor()
        await p.screenshot({ path: 'e2e/.out/site-preview-5a-checks.png' })
        await inspector(p, 'Versions')
        await insp.getByText(/^v1 · Today, \d{1,2}:\d{2} [ap]m$/).waitFor()
        assert.equal(await insp.getByText('Preview', { exact: true }).count(), 1)
        await p.screenshot({ path: 'e2e/.out/site-preview-5-versions.png' })
      })

      await t.step('checks to fix: the card and the Checks tab say so', async () => {
        await db`update site_deployments set checks_passed = false, checks = ${db.json(verdict(false))} where site_id = ${SITE}`
        await reload(p)
        assert.equal(await card(p).getByText(/fix/i).count(), 0, 'the bar draws no To fix chip')
        await p.getByRole('tab', { name: 'Checks 1 to fix' }).click()
        const insp = p.getByRole('complementary', { name: 'Inspector' })
        await insp.getByRole('tabpanel').getByText('1 to fix', { exact: true }).waitFor()
        const first = insp.locator('[data-check]').first()
        assert.equal(await first.getAttribute('data-check'), 'fix', 'failures first')
        await first.getByText('130 kB first load · over 120 kB').waitFor()
        await p.screenshot({ path: 'e2e/.out/site-preview-P-checks-fix.png' })
      })

      await t.step('a link on another host never opens', async () => {
        // A host the column accepts (this team) of another site's project: the card's pin refuses it (security LOW-3).
        await db`update site_deployments set url = ${`https://site-ffff0000-x-${SITES_TEAM_SLUG}.vercel.app`} where site_id = ${SITE}`
        await reload(p)
        await card(p).getByText(/^Preview · v\d+$/).waitFor()
        assert.equal(await pane(p).getByRole('link', { name: 'Open preview in a new tab' }).count(), 0)
        await db`update site_deployments set url = ${LINK} where site_id = ${SITE}`
      })

      await t.step('a newer build fails: the last preview is kept, with Build again', async () => {
        await rows([[30, { ready: true, url: LINK, checks: true }], [4, { failed: true }]])
        await reload(p)
        await pane(p).getByText('We couldn’t build the preview.').waitFor()
        await pane(p).getByText('Your last preview is still up.').waitFor()
        await card(p).getByText('Preview · v1', { exact: true }).waitFor()
        assert.equal(await card(p).getByText('Build failed').count(), 0, 'a status chip beside the stop card')
        await inspector(p, 'Versions')
        await p.getByRole('complementary', { name: 'Inspector' }).getByText('Build failed', { exact: true }).waitFor()
        assert.equal(await pane(p).getByRole('link', { name: 'Open preview in a new tab' }).getAttribute('href'), LINK)
        await p.screenshot({ path: 'e2e/.out/site-preview-6-failed.png' })
      })

      await t.step('taking too long (stale) and cancelled', async () => {
        await rows([[30, { ready: true, url: LINK, checks: true }], [25, { building: true }]])
        await reload(p)
        await pane(p).getByText('The build hasn’t finished.').waitFor()
        await inspector(p, 'Versions')
        await p.getByRole('complementary', { name: 'Inspector' }).getByText('Taking too long', { exact: true }).waitFor()
        await p.screenshot({ path: 'e2e/.out/site-preview-7-stale.png' })
        await rows([[4, { canceled: true }]])
        await reload(p)
        await pane(p).getByText('The build stopped before it finished.').waitFor()
        assert.equal(await pane(p).getByText('Your last preview is still up.').count(), 0, 'nothing kept, so no line')
      })

      await t.step('the answer never carries the gate’s verdict, nor another store’s builds', async () => {
        const other = await addSite(B, true)
        await dep(other, B, 3, { building: true, url: `https://site-${other.slice(0, 8)}-x-${SITES_TEAM_SLUG}.vercel.app` })
        await rows([[30, { ready: true, url: LINK, checks: false }], [4, { failed: true }]])
        const r = await owner.c.request.get(`${STUDIO}/rows?store=${S}`)
        assert.equal(r.status(), 200)
        const body = await r.text()
        assert.match(body, /Phone speed/, 'the check rows ride the answer as words')
        const leak = new RegExp(`${VERDICT}|/products/|"items"|first_load|no_cost|own_scripts|${other.slice(0, 8)}`, 'i')
        assert.doesNotMatch(body, leak, 'a verdict code, the site’s text or another store in the answer')
        await reload(p)
        assert.doesNotMatch(await p.content(), leak, 'a verdict code, the site’s text or another store in the page')
        assert.equal((await owner.c.request.get(`${STUDIO}/rows?store=${B}`)).status(), 409, 'another store named')
        assert.equal((await owner.c.request.get(`${STUDIO}/rows?store=${S}`, { headers: { 'sec-fetch-site': 'cross-site' } })).status(), 403)
      })

      await t.step('phone: the Website tab shows the card; no sideways scroll; axe at 390 and 1280', async () => {
        await rows([[30, { ready: true, url: LINK, checks: true }], [4, { failed: true }]])
        await reload(p)
        assert.deepEqual(await audit(p), [])
        await p.setViewportSize({ width: 390, height: 844 })
        await p.getByRole('button', { name: 'Website' }).click()
        await pane(p).getByText('We couldn’t build the preview.').waitFor()
        await pane(p).getByRole('button', { name: 'Build again' }).waitFor()
        assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'no sideways scroll at 390')
        // The bar is one row (the mockup's `.cbar`): every item on one line; the bar scrolls sideways when it can't fit.
        const mids = await card(p).evaluate((c) => [...c.parentElement.children, ...c.children].filter((e) => e !== c)
          .map((e) => { const b = e.getBoundingClientRect(); return Math.round(b.top + b.height / 2) }))
        assert.ok(Math.max(...mids) - Math.min(...mids) <= 2, `the bar wrapped: ${mids}`)
        assert.deepEqual(await audit(p), [])
        await p.screenshot({ path: 'e2e/.out/site-preview-8-phone-failed.png' })
        await rows([[3, { building: true }], [40, { ready: true, url: LINK, checks: true }]])
        await p.reload(); await p.getByRole('button', { name: 'Website' }).click()
        await card(p).getByText('Building', { exact: true }).waitFor()
        assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true)
        await p.screenshot({ path: 'e2e/.out/site-preview-9-phone-building.png' })
        await p.setViewportSize({ width: 1280, height: 860 })
      })

      await t.step('a Builder reads the same card, read-only: no Build again, no verdict', async () => {
        await rows([[30, { ready: true, url: LINK, checks: false }], [4, { failed: true }]])
        const x = await as('builder', S)
        await x.p.goto(STUDIO)
        await pane(x.p).getByText('We couldn’t build the preview.').waitFor()
        await card(x.p).getByText('Preview · v1', { exact: true }).waitFor()
        assert.equal(await pane(x.p).getByRole('link', { name: 'Open preview in a new tab' }).getAttribute('href'), LINK)
        assert.equal(await pane(x.p).getByRole('button', { name: 'Build again' }).count(), 0, 'a Builder asked for a build')
        await inspector(x.p, 'Checks')
        await x.p.getByRole('complementary', { name: 'Inspector' }).getByText('To fix', { exact: true }).waitFor()
        assert.equal(await x.p.locator('[data-check]').count(), 0, 'a Builder read the verdict')
        assert.doesNotMatch(await x.p.content(), new RegExp(VERDICT))
        await x.p.screenshot({ path: 'e2e/.out/site-preview-10-builder.png' })
        await x.c.close()
      })

      await t.step('Build again asks the agent for the preview again', async () => {
        await reload(p)
        await pane(p).getByRole('button', { name: 'Build again' }).click()
        await p.getByRole('complementary', { name: 'Chat' }).getByText('Build the preview again').waitFor()
        await until(async () => (await p.getByRole('complementary', { name: 'Chat' }).getByRole('button', { name: 'Send' }).isEnabled()) || (await cron(), false), 30_000)
      })
      await owner.c.close()
    } finally {
      await db`delete from platform_switches where key = 'studio_partners'`
      await db`update studio_sessions set ended_at = now(), end_reason = 'stopped' where tenant_id in ${db([S, B])} and ended_at is null`
    }
  },
}
