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
// Screenshots e2e/.out/site-preview-*.png; the Studio screen's states (mockup docs/mockups/2026-12-02-studio-screen.html)
// at 1280 and 390 in e2e/.out/studio-screen/ (or $STUDIO_SHOTS), what mockup-parity-reviewer compares with the mockup.
// The Studio screen (2026-12-02): the version tag is the one status in the top row; a failed build's card sits in the
// chat; the closed panel's button carries a count (checks to fix) or a dot (a failed build), pulses once an event and
// opens the tab that needs the person; Ask the agent to fix fills the box and sends nothing.
// =============================================================================
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdirSync, readFileSync } from 'node:fs'
import { PORTS, SITES_TEAM_SLUG, USERS, idle, partnerOn, signedIn, until } from '../lib.mjs'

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
          ${o.failed ? ago(min - 2) : null}, ${o.failed ? (o.code ?? 'build_failure') : null}, ${o.canceled ? ago(min - 2) : null}, ${o.url ?? null},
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
    const tag = (p) => p.locator('[data-version-tag]')
    const chatOf = (p) => p.getByRole('complementary', { name: 'Chat' })
    const panelOf = (p) => p.getByRole('complementary', { name: 'Design, Checks and Versions' })
    const toggle = (p) => p.getByRole('button', { name: /^(Show|Hide) Design, Checks and Versions/ })
    const openLink = (p) => p.getByRole('link', { name: 'Open preview in a new tab' })
    const reload = async (p) => { await p.reload(); await p.getByRole('main', { name: 'Preview' }).waitFor() }
    /** Every finite animation and transition done (a menu's fade-in), before a shot. */
    const settled = (p) => p.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => null))))
    const showPanel = async (p, tab) => {
      if (!(await panelOf(p).isVisible())) await toggle(p).click()
      if (tab) await panelOf(p).getByRole('tab', { name: new RegExp(`^${tab}`) }).click()
    }

    try {
      const owner = await as('partner', S)
      const p = owner.p
      // The site's preview host, stubbed: the frame never reaches the outside world from a flow.
      await owner.c.route(/^https:\/\/site-[0-9a-f]{8}-[a-z0-9-]+\.vercel\.app\//, (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Site</title><p>The site preview stub</p>' }))
      await t.step('no site: no version tag', async () => {
        await p.goto(STUDIO)
        await p.locator('iframe[title="Website preview"]').waitFor()
        assert.equal(await tag(p).count(), 0)
      })

      SITE = await addSite(S, false)
      const LINK = linkOf(SITE)
      await t.step('a site with no repository yet: Not set up yet', async () => {
        await reload(p)
        await tag(p).getByText('Not set up yet').waitFor()
        assert.equal(await openLink(p).count(), 0)
        await p.screenshot({ path: 'e2e/.out/site-preview-1-not-set-up.png' })
      })

      await db`update sites set repository_id = 7300001, host_project_id = 'prj_e2esp1' where id = ${SITE}`
      await t.step('registered, nothing built: no tag', async () => {
        await reload(p)
        assert.equal(await tag(p).count(), 0)
      })

      await t.step('queued, then building: "Building v1" is the one status in the top row, a line across the preview', async () => {
        await rows([[1, { pushed: false }]])
        await reload(p)
        await tag(p).getByText('Building v1', { exact: true }).waitFor()
        assert.equal(await tag(p).getAttribute('data-version-tag'), 'building')
        await p.getByRole('main', { name: 'Preview' }).getByRole('progressbar', { name: 'Building v1' }).waitFor()
        assert.equal(await p.getByText(/min|Queued/).count(), 0, 'a time estimate or a second chip in the row')
        await p.screenshot({ path: 'e2e/.out/site-preview-2-queued.png' })
        await rows([[3, { building: true }]])
        await reload(p)
        await tag(p).getByText('Building v1', { exact: true }).waitFor()
        await p.screenshot({ path: 'e2e/.out/site-preview-3-building.png' })
      })

      await t.step('the build finishes while the page is open: the tag follows by itself, with its link', async () => {
        await db`update site_deployments set building_at = now() - interval '1 minute', ready_at = now(), url = ${LINK},
          checks_passed = true, checks = ${db.json(verdict(true))}, checks_version = 1, checked_at = now() where site_id = ${SITE}`
        await tag(p).getByText('v1', { exact: true }).waitFor({ timeout: 30_000 })
        assert.equal(await p.getByRole('progressbar').count(), 0, 'the build line stays')
        await p.locator('[role="status"]').filter({ hasText: 'Preview ready' }).waitFor()
        const open = openLink(p)
        assert.equal(await open.getAttribute('href'), LINK)
        assert.equal(await open.getAttribute('target'), '_blank')
        assert.match((await open.getAttribute('rel')) ?? '', /noopener/)
        assert.equal(await tag(p).count(), 1, 'one status in the top row')
        assert.equal(await p.locator('[data-mark]').count(), 0, 'nothing needs the person')
        // The frame shows the site's own preview now (owner 2026-12-04), sandboxed as before; the stub stands in for the host.
        const frame = p.locator('iframe[title="Website preview"]')
        await p.waitForFunction((want) => document.querySelector('iframe[title="Website preview"]')?.getAttribute('src') === want, `${LINK}/`)
        assert.equal(await frame.getAttribute('sandbox'), 'allow-same-origin')
        await p.frameLocator('iframe[title="Website preview"]').getByText('The site preview stub').waitFor()
        const csp = (await p.request.get(STUDIO)).headers()['content-security-policy'] ?? ''
        assert.match(csp, /frame-src 'self' https:\/\/\*\.vercel\.app(;|$)/)
        await p.screenshot({ path: 'e2e/.out/site-preview-4-ready.png' })
      })

      await t.step('Checks and Versions: passed folded into one line; the build listed', async () => {
        await showPanel(p, 'Checks')
        const insp = panelOf(p)
        await insp.getByText('5 passed', { exact: true }).waitFor()
        assert.equal(await insp.locator('[data-check="ok"]').count(), 5, 'one row a check')
        assert.equal(await insp.locator('[data-check="fix"]').count(), 0)
        await p.screenshot({ path: 'e2e/.out/site-preview-5a-checks.png' })
        await showPanel(p, 'Versions')
        await insp.getByText(/^v1 · Today, \d{1,2}:\d{2} [ap]m$/).waitFor()
        assert.equal(await insp.getByText('Preview', { exact: true }).count(), 1)
        await p.screenshot({ path: 'e2e/.out/site-preview-5-versions.png' })
      })

      await t.step('checks to fix: a count on the closed panel’s button, pulsed once; it opens Checks; Ask the agent to fix fills the box', async () => {
        await db`update site_deployments set checks_passed = false, checks = ${db.json(verdict(false))} where site_id = ${SITE}`
        await reload(p)
        assert.equal(await panelOf(p).count(), 0, 'the panel is closed at every visit')
        const mark = p.locator('[data-mark="fix"]')
        assert.equal(await mark.textContent(), '1')
        assert.equal(await mark.getAttribute('data-pulse'), '', 'a new event pulses')
        assert.equal(await toggle(p).getAttribute('aria-label'), 'Show Design, Checks and Versions. 1 check to fix')
        assert.equal(await tag(p).getByText(/fix/i).count(), 0, 'the top row draws no To fix chip')
        // It plays once: the mark drawn again when the panel closes does not pulse again (design review HIGH 1).
        await toggle(p).click(); await panelOf(p).waitFor(); await toggle(p).click(); await panelOf(p).waitFor({ state: 'detached' })
        assert.equal(await p.locator('[data-mark="fix"]').getAttribute('data-pulse'), null, 'pulsed again when the panel closed')
        await reload(p)
        assert.equal(await p.locator('[data-mark="fix"]').getAttribute('data-pulse'), null, 'pulsed again on a reload')
        await toggle(p).click()
        const insp = panelOf(p)
        assert.equal(await insp.getByRole('tab', { name: 'Checks 1 to fix' }).getAttribute('aria-selected'), 'true', 'the button opens the tab that needs the person')
        const first = insp.locator('[data-check]').first()
        assert.equal(await first.getAttribute('data-check'), 'fix', 'failures first')
        await first.getByText('130 kB first load. The limit is 120 kB.').waitFor()
        await insp.getByText('4 passed', { exact: true }).waitFor()
        await p.screenshot({ path: 'e2e/.out/site-preview-P-checks-fix.png' })
        const lines = await chatOf(p).locator('p').count()
        await first.getByRole('button', { name: 'Ask the agent to fix' }).click()
        const box = chatOf(p).getByRole('textbox', { name: 'Ask for a change' })
        assert.equal(await box.inputValue(), 'Fix the Phone speed check. 130 kB first load. The limit is 120 kB.')
        assert.equal(await chatOf(p).locator('p').count(), lines, 'nothing was sent')
        await box.fill('')
      })

      await t.step('a link on another host never opens', async () => {
        // A host the column accepts (this team) of another site's project: the card's pin refuses it (security LOW-3).
        await db`update site_deployments set url = ${`https://site-ffff0000-x-${SITES_TEAM_SLUG}.vercel.app`} where site_id = ${SITE}`
        await reload(p)
        await tag(p).getByText(/^v\d+$/).waitFor()
        assert.equal(await openLink(p).count(), 0)
        assert.equal(await p.locator('iframe[title="Website preview"]').getAttribute('src'), '/console/studio-preview', 'the frame keeps the old preview')
        await db`update site_deployments set url = ${LINK} where site_id = ${SITE}`
      })

      await t.step('a newer build fails: the card in the chat, the last preview kept; a dot on the button opens Versions', async () => {
        await rows([[30, { ready: true, url: LINK, checks: true }], [4, { failed: true }]])
        await reload(p)
        await chatOf(p).getByText('We couldn’t build the preview.').waitFor()
        // Why it stopped leads the line, then what is kept (Studio pilot 2026-12-04).
        await chatOf(p).getByText('We couldn’t build this version. Your last preview is still up.', { exact: true }).waitFor()
        await chatOf(p).getByRole('button', { name: 'Build again' }).waitFor()
        await tag(p).getByText('v1', { exact: true }).waitFor()
        assert.equal(await p.locator('[data-mark="fail"]').count(), 1)
        assert.equal(await toggle(p).getAttribute('aria-label'), 'Show Design, Checks and Versions. Build failed')
        await toggle(p).click()
        assert.equal(await panelOf(p).getByRole('tab', { name: 'Versions' }).getAttribute('aria-selected'), 'true')
        await panelOf(p).getByText('Build failed', { exact: true }).waitFor()
        assert.equal(await openLink(p).getAttribute('href'), LINK)
        await p.screenshot({ path: 'e2e/.out/site-preview-6-failed.png' })
      })

      await t.step('a build that pushed nothing says why on the stop card, never its code', async () => {
        for (const [code, why] of [['no_changes', 'Nothing changed since the last preview.'], ['no_archive', 'The site wasn’t packaged in time. Build again.'], ['path_policy', 'A change touched files Studio can’t change.']]) {
          await rows([[4, { failed: true, code }]])
          await reload(p)
          await chatOf(p).getByText('We couldn’t build the preview.').waitFor()
          await chatOf(p).getByText(why, { exact: true }).waitFor()
          assert.doesNotMatch(await p.content(), new RegExp(code), `${code} reached the page`)
        }
        await rows([[4, { failed: true, code: 'github_refused' }]])
        await reload(p)
        await chatOf(p).getByText('We couldn’t build the preview.').waitFor()
        assert.equal(await p.locator('[data-preview-card="failed"] span.text-muted-foreground').count(), 0, 'a line with no plain reason and nothing kept')
        await p.screenshot({ path: 'e2e/.out/site-preview-6b-why.png' })
      })

      await t.step('taking too long (stale) and cancelled', async () => {
        await rows([[30, { ready: true, url: LINK, checks: true }], [25, { building: true }]])
        await reload(p)
        await chatOf(p).getByText('We didn’t hear back from this build.').waitFor()
        await chatOf(p).getByText('Your last preview is still up.', { exact: true }).waitFor()
        await showPanel(p, 'Versions')
        await panelOf(p).getByText('Taking too long', { exact: true }).waitFor()
        await p.screenshot({ path: 'e2e/.out/site-preview-7-stale.png' })
        await rows([[4, { canceled: true }]])
        await reload(p)
        await chatOf(p).getByText('The build stopped before it finished.').waitFor()
        assert.equal(await chatOf(p).getByText('Your last preview is still up.').count(), 0, 'nothing kept, so no line')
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

      await t.step('phone: Chat or Website at the foot, the panel as a sheet; no sideways scroll; axe at 390 and 1280', async () => {
        await rows([[30, { ready: true, url: LINK, checks: true }], [4, { failed: true }]])
        await reload(p)
        assert.deepEqual(await audit(p), [])
        await p.setViewportSize({ width: 390, height: 844 })
        await chatOf(p).getByText('We couldn’t build the preview.').waitFor()
        await chatOf(p).getByRole('button', { name: 'Build again' }).waitFor()
        await p.getByRole('tablist', { name: 'View' }).getByRole('tab', { name: 'Website' }).waitFor()
        assert.deepEqual(await p.getByRole('tablist', { name: 'View' }).getByRole('tab').allTextContents(), ['Chat', 'Website'])
        assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'no sideways scroll at 390')
        // The top row is one 48 px row: back, store, version, the new tab, the panel button.
        const top = await p.locator('header').first().evaluate((h) => Math.round(h.getBoundingClientRect().height))
        assert.equal(top, 48)
        assert.equal(await p.getByRole('button', { name: 'More', exact: true }).count(), 0, 'no ⋯ on a phone')
        assert.deepEqual(await audit(p), [])
        await p.screenshot({ path: 'e2e/.out/site-preview-8-phone-failed.png' })
        await toggle(p).click()
        const sheet = p.getByRole('dialog', { name: 'Design, Checks and Versions' })
        await sheet.getByText('Build failed', { exact: true }).waitFor()
        assert.deepEqual(await audit(p), [])
        await p.screenshot({ path: 'e2e/.out/site-preview-8b-phone-sheet.png' })
        await sheet.getByRole('button', { name: 'Close' }).click()
        await sheet.waitFor({ state: 'detached' })
        await rows([[3, { building: true }], [40, { ready: true, url: LINK, checks: true }]])
        await p.reload(); await p.getByRole('tab', { name: 'Website' }).click()
        await p.getByRole('main', { name: 'Preview' }).getByRole('progressbar', { name: 'Building v2' }).waitFor()
        await tag(p).getByText('Building v2', { exact: true }).waitFor()
        assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true)
        await p.screenshot({ path: 'e2e/.out/site-preview-9-phone-building.png' })
        await p.setViewportSize({ width: 1280, height: 860 })
      })

      await t.step('a Builder reads the same card, read-only: no Build again, no verdict', async () => {
        await rows([[30, { ready: true, url: LINK, checks: false }], [4, { failed: true }]])
        const x = await as('builder', S)
        await x.p.goto(STUDIO)
        await chatOf(x.p).getByText('We couldn’t build the preview.').waitFor()
        await tag(x.p).getByText('v1', { exact: true }).waitFor()
        assert.equal(await openLink(x.p).getAttribute('href'), LINK)
        assert.equal(await x.p.getByRole('button', { name: 'Build again' }).count(), 0, 'a Builder asked for a build')
        await showPanel(x.p, 'Checks')
        await panelOf(x.p).getByText('To fix', { exact: true }).waitFor()
        assert.equal(await x.p.locator('[data-check]').count(), 0, 'a Builder read the verdict')
        assert.doesNotMatch(await x.p.content(), new RegExp(VERDICT))
        await x.p.screenshot({ path: 'e2e/.out/site-preview-10-builder.png' })
        await x.c.close()
      })

      await t.step('Build again asks the agent for the preview again', async () => {
        await reload(p)
        await chatOf(p).getByRole('button', { name: 'Build again' }).click()
        await chatOf(p).getByText('Build the preview again').waitFor()
        await until(async () => (await idle(chatOf(p))) || (await cron(), false), 30_000)
      })

      await t.step('the screen’s states, shot at 1280 and 390 (mockup 2026-12-02): idle, thinking, replying, building, ready, 1 to fix, failed', async () => {
        const SHOTS = process.env.STUDIO_SHOTS ?? 'e2e/.out/studio-screen'
        mkdirSync(SHOTS, { recursive: true })
        const [pm] = await db`select partner_member_id as m from members where tenant_id = ${S} and user_id = ${P.id}`
        const turn = async ({ replied = false, done = false, built = false } = {}) => {
          await db`update studio_sessions set ended_at = now(), end_reason = 'stopped' where tenant_id = ${S} and ended_at is null`
          const [s] = await db`insert into studio_sessions (tenant_id, partner_id, partner_member_id, user_id) values (${S}, ${PID}, ${pm.m}, ${P.id}) returning id`
          await db`insert into studio_messages (tenant_id, partner_id, session_id, kind, text) values (${S}, ${PID}, ${s.id}, 'person', 'Make the hero warmer and the heading softer')`
          const [tn] = await db`insert into studio_turns (tenant_id, partner_id, session_id, started_at, ended_at, user_message_event_id)
            values (${S}, ${PID}, ${s.id}, now(), ${done ? new Date() : null}, ${'sevt_e2e_shot_' + Date.now()}) returning id`
          if (replied) await db`insert into studio_messages (tenant_id, partner_id, session_id, kind, text) values (${S}, ${PID}, ${s.id}, 'agent', ${done ? 'Made the hero warmer. Softened the heading.' : 'Made the hero warmer'})`
          if (built) await db`insert into studio_tool_calls (tenant_id, partner_id, session_id, turn_id, tool_use_id, name, input, created_at, executed_at, result, is_error, answered_at)
            values (${S}, ${PID}, ${s.id}, ${tn.id}, ${'sevt_e2e_pb_' + Date.now()}, 'preview_build', '{}', now(), now(), '{}', false, now())`
        }
        const shot = async (name, o = {}) => {
          for (const width of [1280, 390]) {
            await p.setViewportSize({ width, height: width === 390 ? 844 : 860 })
            await p.reload(); await p.locator('[data-shell]').waitFor()
            if (width === 390 && o.site) await p.getByRole('tab', { name: 'Website' }).click()
            if (o.panel) { await toggle(p).click(); await p.locator('[role="tabpanel"]:not([hidden])').first().waitFor() }
            if (o.wait) await o.wait(p)
            await settled(p); await p.screenshot({ path: `${SHOTS}/${name}-${width}.png` })
          }
        }
        await db`update studio_sessions set ended_at = now(), end_reason = 'stopped' where tenant_id = ${S} and ended_at is null`
        await db`delete from site_deployments where site_id = ${SITE}`
        await db`insert into studio_sessions (tenant_id, partner_id, partner_member_id, user_id, ended_at, end_reason) values (${S}, ${PID}, ${pm.m}, ${P.id}, now(), 'stopped')`
        await shot('1-idle', { wait: (q) => chatOf(q).getByText('No requests yet').waitFor() })
        await shot('1b-idle-panel-open', { panel: true })
        // Design's Colours: the four drawn, then +7 more opens all eleven with their values (parity 1).
        await shot('1c-idle-colours-open', { panel: true, wait: async (q) => {
          assert.equal(await q.getByRole('img', { name: /^(Accent|Background|Panel|Text) #/ }).count(), 4)
          await q.locator('summary', { hasText: '+7 more' }).click(); await q.getByText('Control edge', { exact: true }).waitFor()
        } })
        await rows([[60, { ready: true, url: LINK, checks: true }]])
        await turn()
        await shot('2-thinking', { wait: (q) => chatOf(q).locator('[role=status][data-steps="Thinking"]').waitFor() })
        await turn({ replied: true })
        await shot('3-replying', { wait: (q) => chatOf(q).locator('[role=status][data-steps="Writing"]').waitFor() })
        await turn({ replied: true, done: true, built: true })
        await rows([[60, { ready: true, url: LINK, checks: true }], [1, { building: true }]])
        // A build can't be stopped from Studio: Send stays, off, while it runs (Deviations).
        await shot('4-building', { wait: async (q) => {
          await chatOf(q).locator('[role=status] > .sr-only', { hasText: /^Building$/ }).waitFor()
          assert.equal(await chatOf(q).getByRole('button', { name: 'Send message' }).getAttribute('aria-disabled'), 'true', 'Send on while a build runs')
        } })
        await shot('4b-building-website', { site: true })
        await rows([[60, { ready: true, url: LINK, checks: true }], [3, { ready: true, url: LINK, checks: true }]])
        await shot('5-ready', { wait: (q) => chatOf(q).locator('[role=status] > .sr-only', { hasText: /^Ready$/ }).waitFor() })
        await shot('5b-ready-website', { site: true })
        await rows([[60, { ready: true, url: LINK, checks: true }], [3, { ready: true, url: LINK, checks: false }]])
        await shot('6-fix', { wait: (q) => chatOf(q).locator('[role=status] > .sr-only', { hasText: /^Ready. 1 check to fix$/ }).waitFor() })
        await shot('6b-fix-panel-open', { panel: true })
        await rows([[60, { ready: true, url: LINK, checks: true }], [3, { failed: true }]])
        await shot('7-failed', { wait: (q) => chatOf(q).locator('[role=status] > .sr-only', { hasText: /^Build failed$/ }).waitFor() })
        await shot('7b-failed-panel-open', { panel: true })
        // The top row as the window narrows: 1100 moves Phone or Computer and the new tab into ⋯; 900 opens the panel over the preview.
        for (const width of [1100, 900]) {
          await p.setViewportSize({ width, height: 860 }); await reload(p)
          assert.equal(await p.getByRole('tablist', { name: 'Device' }).count(), 0, `Phone or Computer in the row at ${width}`)
          await p.getByRole('button', { name: 'More', exact: true }).click()
          assert.deepEqual(await p.getByRole('menuitem').allInnerTexts().then((x) => x.map((s) => s.split('\n')[0].trim())), ['Hide chat', 'Preview only', 'Show shortcuts', 'Phone', 'Computer', 'Open preview in a new tab'])
          await settled(p); await p.screenshot({ path: `${SHOTS}/8-top-row-${width}-menu.png` })
          await p.keyboard.press('Escape')
          if (width === 900) {
            // Over the preview, Esc inside the panel closes it and focus goes back to its button (design review 6).
            await toggle(p).click(); await panelOf(p).waitFor(); await settled(p)
            await p.screenshot({ path: `${SHOTS}/8-top-row-900-panel-over.png` })
            await panelOf(p).getByRole('tab', { selected: true }).focus(); await p.keyboard.press('Escape')
            await panelOf(p).waitFor({ state: 'detached' })
            await until(() => p.evaluate(() => document.activeElement?.getAttribute('aria-label')?.startsWith('Show Design')), 3000).catch(async () => {
              assert.fail(`focus back on the panel button, not ${await p.evaluate(() => document.activeElement?.outerHTML.slice(0, 120))}`)
            })
          }
        }
        await p.setViewportSize({ width: 1280, height: 860 }); await reload(p)
        const more = () => p.getByRole('button', { name: 'More', exact: true })
        const items = () => p.getByRole('menuitem').allInnerTexts().then((x) => x.map((s) => s.split('\n')[0].trim()))
        await more().click()
        assert.deepEqual(await items(), ['Hide chat', 'Preview only', 'Show shortcuts'])
        assert.equal(await p.getByRole('menuitem', { name: 'Hide chat' }).getAttribute('aria-keyshortcuts'), '[')
        await settled(p); await p.screenshot({ path: `${SHOTS}/8-top-row-1280-menu.png` })
        // Preview only: one Show chat, never two (design review HIGH 2).
        await p.getByRole('menuitem', { name: 'Preview only' }).click()
        await more().click()
        assert.deepEqual(await items(), ['Show chat', 'Show shortcuts'])
        await settled(p); await p.screenshot({ path: `${SHOTS}/8-top-row-1280-menu-preview-only.png` })
        await p.getByRole('menuitem', { name: 'Show chat' }).click()
        await chatOf(p).waitFor()
      })
      await owner.c.close()
    } finally {
      await db`delete from platform_switches where key = 'studio_partners'`
      await db`update studio_sessions set ended_at = now(), end_reason = 'stopped' where tenant_id in ${db([S, B])} and ended_at is null`
    }
  },
}
