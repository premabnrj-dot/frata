import { execSync, spawn } from 'node:child_process'
import { existsSync, writeFileSync, openSync, rmSync } from 'node:fs'
process.env.E2E_PORT_OFFSET = '500'
const W = '/home/user/frata/.claude/worktrees/agent-a1264c0066eda6a92'
const { up, down } = await import(W + '/e2e/stack.mjs')
const D = '/tmp/claude-0/-home-user-frata/d33e32af-55cc-5168-a384-fbf1dfb2be83/scratchpad/lane-c'
const LAB = '/tmp/claude-0/-home-user-frata/d33e32af-55cc-5168-a384-fbf1dfb2be83/scratchpad/lab'
const tag = process.argv[2] ?? 'base'
rmSync(D + '/stop', { force: true }); rmSync(D + '/ready-' + tag, { force: true })
const s = await up({ build: process.argv[3] !== 'nobuild' })
execSync('psql "' + s.adminUrl + '" -q -v ON_ERROR_STOP=1 -f ' + LAB + '/stress-big.sql', { stdio: 'inherit' })
await s.db.unsafe('analyze')
// Replace only THIS stack's fake auth (port 54899), found by its port: never a broad pkill.
try { const pid = execSync("ss -ltnp 'sport = :54899' | grep -o 'pid=[0-9]*' | head -1 | cut -d= -f2").toString().trim(); if (pid) process.kill(Number(pid)) } catch {}
await new Promise((r) => setTimeout(r, 800))
const log = openSync(D + '/auth-fake-' + tag + '.log', 'w')
const auth = spawn('node', [D + '/counting-auth.mjs'], { env: { ...process.env, PORT: '54899', AUTH_LOG: D + '/auth-requests.log' }, stdio: ['ignore', log, log], detached: true })
await new Promise((r) => setTimeout(r, 800))
writeFileSync(D + '/ready-' + tag, JSON.stringify({ adminUrl: s.adminUrl }))
console.log('READY')
while (!existsSync(D + '/stop')) await new Promise((r) => setTimeout(r, 1000))
try { process.kill(-auth.pid) } catch {}
await down(s.db, s.adb)
process.exit(0)
