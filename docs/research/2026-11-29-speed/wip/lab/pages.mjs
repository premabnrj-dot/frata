// node pages.mjs console|admin|partner  -> results-<role>.json
import { connect, signedIn, partnerOn, USERS, CONSOLE, KESAR, INIT, watchRsc, clickMeasure, fullLoad, oneRequest, sleep, median, save } from './lab.mjs'
const role = process.argv[2]
const { db, browser } = await connect()
let who = 'owner', home, entries
if (role === 'console') {
  who = 'owner'; home = '/console'
  const ordersList = '/console/orders'
  entries = [
    { name: 'Home', path: '/console', from: '/console/orders' },
    { name: 'Orders', path: '/console/orders' },
    { name: 'Order', path: null, from: ordersList, pick: { page: ordersList, re: /^\/console\/orders\/\d+$/ } },
    { name: 'Products', path: '/console/products' },
    { name: 'Product', path: null, from: '/console/products', pick: { page: '/console/products', re: /^\/console\/products\/(?!new$|import$|photos$|tax$)[a-z0-9-]+$/ } },
    { name: 'Customers', path: '/console/customers' },
    { name: 'Notices (inbox)', path: '/console/notices' },
    { name: 'Communication app', path: '/console/apps/communication', from: '/console/apps' },
    { name: 'Analytics', path: '/console/analytics' },
    { name: 'Offers', path: '/console/offers' },
    { name: 'Settings', path: '/console/settings' },
    { name: 'Apps', path: '/console/apps' },
    { name: 'Content', path: '/console/content' },
    { name: 'Brand', path: '/console/brand' },
    { name: 'Look', path: '/console/look' },
    { name: 'Look customizer', path: '/console/look/customize', from: '/console/look' },
    { name: 'Collections', path: '/console/collections' },
    { name: 'Activity', path: '/console/activity' },
  ]
} else if (role === 'admin') {
  who = 'frata'; home = '/admin'
  entries = [
    { name: 'Admin Today', path: '/admin', from: '/admin/merchants' },
    { name: 'Merchants', path: '/admin/merchants' },
    { name: 'Merchant (Kesar)', path: `/admin/merchants/${KESAR}`, from: '/admin/merchants' },
    { name: 'Plans', path: '/admin/plans' },
    { name: 'Billing', path: '/admin/billing' },
    { name: 'Activity', path: '/admin/activity' },
    { name: 'Trials', path: '/admin/trials' },
    { name: 'Partners', path: '/admin/partners' },
  ]
} else {
  who = 'partner'; home = '/partner'
  const P = USERS.partner
  await db`insert into auth.users (id, email, email_confirmed_at) values (${P.id}, ${P.email}, now()) on conflict (id) do nothing`
  await partnerOn(db, KESAR, P)
  const [link] = await db`select id from partner_links where tenant_id = ${KESAR} and removed_at is null`
  entries = [
    { name: 'Partner Clients', path: '/partner', from: '/partner/details' },
    { name: 'Client (Kesar)', path: `/partner/clients/${link.id}`, from: '/partner' },
    { name: 'Your details', path: '/partner/details' },
    { name: 'Team', path: '/partner/team' },
    { name: 'Credits and billing', path: '/partner/credits' },
    { name: 'Developer', path: '/partner/developer' },
  ]
}
const ctx = await signedIn(browser, who, { viewport: { width: 1280, height: 800 } })
await ctx.addInitScript(INIT)
const page = await ctx.newPage(); page.setDefaultTimeout(20000)
const errs = []; page.on('pageerror', (e) => errs.push(e.message))
const rsc = watchRsc(page)
import { existsSync, readFileSync } from 'node:fs'
const ONLY = process.env.ONLY?.split(',')
const res = ONLY && existsSync(`results-${role}.json`) ? JSON.parse(readFileSync(`results-${role}.json`, 'utf8')) : {}
if (ONLY) entries = entries.filter((e) => ONLY.includes(e.name))
const link = (path) => page.locator(`a[href="${path}"]:visible`).first()

// resolve picked paths (an order in the list)
for (const e of entries) if (e.pick) {
  await page.goto(CONSOLE + e.pick.page, { waitUntil: 'load' })
  const hrefs = await page.$$eval('a[href]', (as) => as.map((a) => a.getAttribute('href')))
  e.path = hrefs.find((h) => e.pick.re.test(h))
}
for (const e of entries) res[e.name] = { path: e.path, full: [], one: [], click: [], revisit: null, errs: [] }

// 1. full loads, three passes over all pages (pass 1 = first hit)
for (let pass = 0; pass < 3; pass++) for (const e of entries) {
  try { res[e.name].full.push(await fullLoad(page, CONSOLE + e.path)) } catch (x) { res[e.name].errs.push('full: ' + x.message.split('\n')[0]) }
}
// 2. exactly one document request, twice
for (const e of entries) for (let i = 0; i < 2; i++) { try { res[e.name].one.push(await oneRequest(ctx, CONSOLE + e.path)) } catch (x) { res[e.name].errs.push('one: ' + x.message.split('\n')[0]) } }
save(`results-${role}`, res)

// 3. click navigation
for (const e of entries) {
  const from = e.from ?? home
  const sel = link(e.path)
  for (let rep = 0; rep < 3; rep++) {
    try {
      await page.goto(CONSOLE + from, { waitUntil: 'load' }); await sleep(1500)
      if (!(await sel.count())) { res[e.name].errs.push('no link on ' + from); break }
      res[e.name].click.push(await clickMeasure(page, rsc, () => sel.click()))
    } catch (x) { res[e.name].errs.push('click: ' + x.message.split('\n')[0]) }
  }
  // revisit: now on e.path; go away through the link back to `from`, then return (router cache)
  try {
    const back = link(from)
    if (await back.count()) {
      await back.click(); await page.waitForURL((u) => u.pathname === from.split('?')[0]); await sleep(1200)
      res[e.name].revisit = await clickMeasure(page, rsc, () => sel.click())
    }
  } catch (x) { res[e.name].errs.push('revisit: ' + x.message.split('\n')[0]) }
  save(`results-${role}`, res)
}
res.__pageErrors = errs
save(`results-${role}`, res)
console.log(role, 'done', errs.length, 'page errors')
await browser.close(); await db.end(); process.exit(0)
