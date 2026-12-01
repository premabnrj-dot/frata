// 2026-12-01, the night after the speed release: after a quiet spell, the first request on a paused-then-woken instance
// met the pool's dead connections (write CONNECTION_CLOSED, a null socket, "terminating connection due to
// idle-in-transaction timeout"). On a real Postgres, through a proxy that FREEZES the connections open at that moment
// (sockets stay open, nothing passes: what a paused instance's sockets look like once the pooler has let them go):
// without a gap the next query hangs on a frozen connection (the bug); once the pool has been idle past
// its bar (STALE_AFTER_MS idle, STALE_BUSY_MS with a slot held), db() opens a fresh pool and the query answers. Skipped unless INT_DB_HOST is set (needs a login role
// frata_app, password INT_DB_PASSWORD or 'x').
import { describe, expect, it, vi } from 'vitest'
import { createServer, connect, type Socket } from 'node:net'
import { sql } from 'drizzle-orm'

const host = process.env.INT_DB_HOST
const dbName = process.env.INT_DB_NAME ?? 'frata_proof'
const pass = process.env.INT_DB_PASSWORD ?? 'x'

/** Forwards every connection; `freeze()` stops the ones open now from passing anything, both ways, and keeps them open. */
async function freezingProxy(target: string) {
  const [h, p] = target.split(':')
  const open: { frozen: boolean }[] = [], sockets: Socket[] = []
  const server = createServer((client: Socket) => {
    const up = connect(Number(p), h!)
    sockets.push(client, up)
    const c = { frozen: false }; open.push(c)
    client.on('data', (d) => { if (!c.frozen) up.write(d) })
    up.on('data', (d) => { if (!c.frozen) client.write(d) })
    client.on('close', () => up.destroy()); up.on('close', () => client.destroy())
    client.on('error', () => up.destroy()); up.on('error', () => client.destroy())
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  return {
    port: (server.address() as { port: number }).port,
    connections: () => open.length,
    freeze: () => { for (const c of open) c.frozen = true },
    close: () => { server.close(); for (const s of sockets) s.destroy() },
  }
}

const within = <T>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<'hung'>((r) => setTimeout(() => r('hung'), ms))])

describe.skipIf(!host)('the app pool after its instance slept', () => {
  it('a frozen connection hangs a query; after the instance slept db() opens a fresh pool and the query answers', async () => {
    vi.resetModules()
    const px = await freezingProxy(host!)
    process.env.DATABASE_URL = `postgresql://frata_app:${pass}@127.0.0.1:${px.port}/${dbName}`
    const { db, STALE_BUSY_MS } = await import('../index')
    const info: string[] = []
    const spy = vi.spyOn(console, 'info').mockImplementation((m: string) => { info.push(m) })
    try {
      // Four connections opened at once, then idle: as a pool after a burst of a page's reads.
      const one = await Promise.all([1, 1, 1, 1].map(() => db().execute<{ n: number }>(sql`select 1 as n, pg_sleep(0.1)`)))
      expect(one.map((r) => r[0]?.n)).toEqual([1, 1, 1, 1])
      const before = px.connections()
      expect(before).toBe(4)

      px.freeze()
      // No gap: the pool trusts its connection and the query never answers (what production met).
      expect(await within(db().execute(sql`select 2 as n`), 1500)).toBe('hung')
      expect(info).toEqual([])

      // The instance "slept" (hours, in production): the next db() drops the pool and opens a fresh one. The hung query
      // still holds its slot, so the bar is the busy one (idle-watch.test.ts covers the idle bar).
      const now = Date.now()
      vi.spyOn(Date, 'now').mockReturnValue(now + STALE_BUSY_MS + 1000)
      const three = await within(db().execute<{ n: number }>(sql`select 3 as n`), 3000)
      expect(three === 'hung' ? three : three[0]?.n).toBe(3)
      expect(px.connections()).toBeGreaterThan(before)
      expect(info.some((m) => m.startsWith('[db] pool silent'))).toBe(true)

      // Used again at once: the same fresh pool, nothing reopened.
      const again = await db().execute<{ n: number }>(sql`select 4 as n`)
      expect(again[0]?.n).toBe(4)
      expect(info.filter((m) => m.startsWith('[db] pool silent'))).toHaveLength(1)
    } finally {
      vi.restoreAllMocks(); spy.mockRestore()
      px.close(); delete process.env.DATABASE_URL
    }
  }, 20_000)
})
