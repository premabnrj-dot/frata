import { connect, signedIn, CONSOLE } from './lab.mjs'
const { db, browser } = await connect(); const ctx = await signedIn(browser, 'owner')
const r = await ctx.request.get(CONSOLE + '/console/look/customize', { maxRedirects: 0 }); console.log(r.status(), r.headers().location)
await browser.close(); await db.end(); process.exit(0)
