import { connect, signedIn, partnerOn, USERS, CONSOLE, KESAR, mark, since, sleep, save } from './lab.mjs'
const { db, browser } = await connect()
const out = {}
const ARM = `window.__armToast = () => { const T = window.__toast = { t0: null, hit: null }; document.addEventListener('click', () => { T.t0 = performance.now(); T.hit = null }, true)
  const loop = () => { if (T.t0 != null && T.hit == null) { const t = document.querySelector('[data-toast]'); if (t && !t.__seen) { T.hit = performance.now() - T.t0; T.kind = t.getAttribute('data-toast'); T.text = (t.textContent || '').slice(0, 60) } } requestAnimationFrame(loop) }; requestAnimationFrame(loop) }`
function watchActions(page) {
  const rows = []
  page.on('response', (r) => { const q = r.request(); if (q.method() === 'POST' && q.headers()['next-action']) { const t = q.timing(); rows.push({ status: r.status(), wait: t.responseStart, total: t.responseEnd }) } })
  return rows
}
async function run(name, page, rows, prep, click, reps = 3) {
  out[name] = []
  for (let i = 0; i < reps; i++) {
    try {
      await prep(i)
      await page.evaluate(() => { document.querySelectorAll('[data-toast]').forEach((e) => e.remove()); window.__armToast() })
      rows.length = 0
      const m = mark()
      await click(i)
      const end = Date.now() + 15000; let T
      while (Date.now() < end) { T = await page.evaluate(() => window.__toast); if (T.hit != null) break; await sleep(25) }
      const d = await since(m, 400)
      out[name].push({ ms: T.hit, kind: T.kind, text: T.text, action: rows.map((r) => ({ wait: r.wait, total: r.total })), stmts: d.total, data: d.data, dups: d.dupExtra, auth: d.auth })
    } catch (x) { out[name].push({ err: x.message.split('\n')[0] }) }
    save('results-actions', out)
  }
}
const mk = async (who, vp = { width: 1280, height: 800 }) => { const ctx = await signedIn(browser, who, { viewport: vp }); await ctx.addInitScript(ARM); const p = await ctx.newPage(); p.setDefaultTimeout(15000); return { ctx, p, rows: watchActions(p) } }

// 1. Console order: Confirm
{
  const { p, rows } = await mk('owner')
  const nums = (await db`select number from orders where tenant_id = ${KESAR} and confirmed_at is null and cancelled_at is null and shipped_at is null order by number limit 6`).map((r) => r.number)
  await run('Console: order page, Confirm -> toast', p, rows,
    async (i) => { await p.goto(`${CONSOLE}/console/orders/${nums[i]}`, { waitUntil: 'load' }); await sleep(1200) },
    async () => {
      await p.getByRole('button', { name: 'Confirm', exact: true }).first().click()
      const d = p.getByRole('dialog').filter({ hasText: /Confirm/ })
      if (await d.first().waitFor({ timeout: 700 }).then(() => true, () => false)) await d.getByRole('button', { name: /^Confirm/ }).last().click()
    })
  // 2. Console settings save (Ctrl+S)
  const spots = ['/console/settings/store', '/console/settings/shipping-costs', '/console/settings/notifications']
  let used = null
  for (const s of spots) { await p.goto(CONSOLE + s, { waitUntil: 'load' }); await sleep(800); const n = await p.locator('main input[type=text], main textarea, #content input[type=text], #content textarea').count(); if (n) { used = s; break } }
  out.__settingsPage = used
  if (used) await run(`Console: ${used} edit + Save -> toast`, p, rows,
    async (i) => { await p.goto(CONSOLE + used, { waitUntil: 'load' }); await sleep(900) },
    async (i) => { const f = p.locator('#content input[type=text], #content textarea, main input[type=text], main textarea').first(); await f.click(); await f.press('End'); await f.pressSequentially(i % 2 ? 'x' : 'y'); const save = p.getByRole('region', { name: 'Unsaved changes' }).getByRole('button', { name: /^Save/ }); if (await save.count()) await save.first().click(); else await p.keyboard.press('Control+s') })
}
// 3. Admin: send a notice to one store
{
  const { p, rows } = await mk('frata')
  await run('Admin: send notice to one store -> toast', p, rows,
    async () => { await p.goto(CONSOLE + '/admin/notices', { waitUntil: 'load' }); await sleep(900); await p.getByRole('button', { name: 'New notice' }).click(); const d = p.getByRole('dialog'); await d.waitFor(); await d.locator('select[name=audience]').selectOption('shop'); await d.locator('input[name=tenantId]').fill(KESAR); await d.locator('input[name=title]').fill('Lab latency test'); await d.locator('input[name=email]').uncheck() },
    async () => { await p.getByRole('dialog').getByRole('button', { name: 'Send notice' }).click() })
}
// 4. Partner: save billing
{
  const P = USERS.partner
  const { p, rows } = await mk('partner')
  const [link] = await db`select id from partner_links where tenant_id = ${KESAR} and removed_at is null`
  await run('Partner: save client billing -> toast', p, rows,
    async (i) => { await p.goto(`${CONSOLE}/partner/clients/${link.id}`, { waitUntil: 'load' }); await sleep(900); await p.getByRole('button', { name: /(Set|Change) billing/ }).click(); const d = p.getByRole('dialog'); await d.waitFor(); await d.getByLabel('Amount a month (₹)').fill(String(12000 + i)) },
    async () => { await p.getByRole('dialog').getByRole('button', { name: 'Save billing' }).click() })
}
save('results-actions', out)
console.log(JSON.stringify(out, null, 1).slice(0, 3500))
await browser.close(); await db.end(); process.exit(0)
