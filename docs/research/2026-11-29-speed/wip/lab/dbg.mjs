import { connect, SHOP, INIT, sleep } from './lab.mjs'
const { db, browser } = await connect()
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
await ctx.addInitScript(INIT)
const p = await ctx.newPage(); p.setDefaultTimeout(8000)
await p.goto(SHOP + '/products/chanderi-kurta-set', { waitUntil: 'load' }); await sleep(1500)
await p.screenshot({ path: 'dbg1.png' })
try { await p.getByRole('button', { name: /^Indigo/ }).first().click(); console.log('colour ok') } catch (e) { console.log('colour', e.message.split('\n').slice(0,12).join('\n')) }
console.log(await p.$$eval('button', bs => bs.map(b => (b.getAttribute('aria-label')||b.textContent).trim().slice(0,40)+'@'+Math.round(b.getBoundingClientRect().top)+(getComputedStyle(b).display))).then(x=>x.join(' | '))); try { await p.getByRole('button', { name: 'M', exact: true }).click(); console.log('size ok') } catch (e) { console.log('size', e.message.split('\n').slice(0,12).join('\n')) }
await p.screenshot({ path: 'dbg2.png' })
await browser.close(); await db.end()
