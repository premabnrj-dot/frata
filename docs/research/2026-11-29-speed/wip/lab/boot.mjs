import { execSync, spawn } from 'node:child_process'
import { existsSync, writeFileSync, openSync, rmSync } from 'node:fs'
import { up, down } from '/home/user/frata/e2e/stack.mjs'
import { adminSql } from '/home/user/frata/e2e/lib.mjs'
const LAB = '/tmp/claude-0/-home-user-frata/d33e32af-55cc-5168-a384-fbf1dfb2be83/scratchpad/lab'
process.env.PATH = `${LAB}/bin:${process.env.PATH}`
rmSync(`${LAB}/stop`, { force: true }); rmSync(`${LAB}/ready`, { force: true })
const t0 = Date.now()
const s = await up({ build: true })
console.log('up in', Date.now() - t0, 'ms')
execSync(`psql "${s.adminUrl}" -q -v ON_ERROR_STOP=1 -f ${LAB}/stress-big.sql`, { stdio: 'inherit' })
await s.db.unsafe('analyze')
await s.db.unsafe(`alter system set log_statement='all'`); await s.db.unsafe('select pg_reload_conf()')
// swap in the counting auth fake
try { execSync('pkill -f "e2e/fakes/auth.mjs"') } catch {}
await new Promise((r) => setTimeout(r, 800))
const log = openSync(`${LAB}/auth-fake.log`, 'w')
const auth = spawn('node', [`${LAB}/counting-auth.mjs`], { env: { ...process.env, PORT: '54399', AUTH_LOG: `${LAB}/auth-requests.log` }, stdio: ['ignore', log, log], detached: true })
await new Promise((r) => setTimeout(r, 800))
const counts = await s.db`select (select count(*) from orders) orders, (select count(*) from order_lines) lines, (select count(*) from products) products, (select count(*) from variants) variants, (select count(*) from tenants) tenants, (select count(distinct phone) from orders) phones`
writeFileSync(`${LAB}/ready`, JSON.stringify({ adminUrl: s.adminUrl, counts: counts[0], authPid: auth.pid }))
console.log('READY', counts[0])
while (!existsSync(`${LAB}/stop`)) await new Promise((r) => setTimeout(r, 1000))
try { process.kill(-auth.pid) } catch {}
await down(s.db, s.adb)
try { execSync(`su postgres -c "/usr/lib/postgresql/16/bin/pg_ctl -D /var/tmp/frata-e2e/data stop -m fast"`) } catch {}
console.log('DOWN')
process.exit(0)
