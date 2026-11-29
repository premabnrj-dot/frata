import http from 'node:http'
import { appendFileSync, writeFileSync } from 'node:fs'
const LOG = process.env.AUTH_LOG
writeFileSync(LOG, '')
const orig = http.createServer
http.createServer = (h) => orig((req, res) => { appendFileSync(LOG, `${Date.now()} ${req.method} ${req.url}\n`); return h(req, res) })
await import('/home/user/frata/.claude/worktrees/agent-a1264c0066eda6a92/e2e/fakes/auth.mjs')
