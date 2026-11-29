// How many round trips a tenant transaction costs through postgres.js (prepare:false), behind a proxy that adds D ms
// each way. node rtt.mjs  (from the worktree, so node_modules resolves)
import { createServer, connect } from 'node:net'
import postgres from 'postgres'
import { drizzle } from 'drizzle-orm/postgres-js'
import { sql } from 'drizzle-orm'
const D = Number(process.env.D ?? 5)
const server = createServer((c) => {
  const up = connect(54351, "127.0.0.1"); c.setNoDelay(true); up.setNoDelay(true)
  c.on('data', (d) => setTimeout(() => up.write(d), D)); up.on('data', (d) => setTimeout(() => c.write(d), D))
  c.on('close', () => up.destroy()); up.on('close', () => c.destroy()); c.on('error', () => up.destroy()); up.on('error', () => c.destroy())
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const port = server.address().port
const raw = postgres(`postgresql://postgres@127.0.0.1:${port}/frata_proof`, { prepare: false, max: 10, fetch_types: process.env.FT !== '0', onnotice: () => {} })
const db = drizzle(raw)
const T = '11111111-1111-1111-1111-111111111111'
const q = (tx, i) => tx.execute(sql`select ${i}::int as n, now()`)
const time = async (name, f) => { await f(); const xs = []; for (let i = 0; i < 5; i++) { const t = performance.now(); await f(); xs.push(performance.now() - t) } xs.sort((a, b) => a - b); console.log(name.padEnd(60), (xs[2] / (2 * D)).toFixed(1), 'RTT', xs[2].toFixed(1), 'ms') }
await time('one param select, no tx', () => db.execute(sql`select ${1}::int`))
await time('one select, no params, no tx', () => db.execute(sql`select 1`))
await time('tx: set_config(param) awaited + 1 select', () => db.transaction(async (tx) => { await tx.execute(sql`select set_config('app.tenant_id', ${T}, true)`); return q(tx, 1) }))
await time('tx: set_config(literal) not awaited + 1 select', () => db.transaction(async (tx) => { const s = tx.execute(sql.raw(`select set_config('app.tenant_id', '${T}', true)`)); s.then(() => {}, () => {}); return q(tx, 1) }))
await time('tx: set_config(literal) awaited + 1 select', () => db.transaction(async (tx) => { await tx.execute(sql.raw(`select set_config('app.tenant_id', '${T}', true)`)); return q(tx, 1) }))
await time('tx: set_config(literal) not awaited + 1 literal select', () => db.transaction(async (tx) => { const s = tx.execute(sql.raw(`select set_config('app.tenant_id', '${T}', true)`)); s.then(() => {}, () => {}); return tx.execute(sql.raw('select 1')) }))
await time('tx: set_config(literal) not awaited + 2 param selects serial', () => db.transaction(async (tx) => { const s = tx.execute(sql.raw(`select set_config('app.tenant_id', '${T}', true)`)); s.then(() => {}, () => {}); await q(tx, 1); return q(tx, 2) }))
await time('tx: set_config(literal) awaited + 2 param selects serial', () => db.transaction(async (tx) => { await tx.execute(sql.raw(`select set_config('app.tenant_id', '${T}', true)`)); await q(tx, 1); return q(tx, 2) }))
await time('tx: set_config(param) awaited + 4 selects Promise.all', () => db.transaction(async (tx) => { await tx.execute(sql`select set_config('app.tenant_id', ${T}, true)`); return Promise.all([1, 2, 3, 4].map((i) => q(tx, i))) }))
await time('4 parallel tx, each set_config + 1 select', () => Promise.all([1, 2, 3, 4].map((i) => db.transaction(async (tx) => { await tx.execute(sql`select set_config('app.tenant_id', ${T}, true)`); return q(tx, i) }))))
await time('tx: 4 parameterless selects Promise.all', () => db.transaction(async (tx) => Promise.all([1, 2, 3, 4].map((i) => tx.execute(sql.raw(`select ${i}`))))))
await raw.end(); server.close()
