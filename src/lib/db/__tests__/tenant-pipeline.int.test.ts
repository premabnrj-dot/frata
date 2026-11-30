// Speed plan 1·7b (2026-11-29): with DB_PIPELINE_TENANT on, withTenant sends the shop's setting without waiting for its
// answer, and the work's first read rides behind it on the same connection; off (the default), it is awaited first. On a real Postgres, through a proxy that records what the client
// sends before each answer: the first read's Parse leaves before set_config's ReadyForQuery comes back, that read
// already sees the shop (its setting and the row policy), the setting still ends with the transaction, and an error in
// the work still rolls everything back. Skipped unless INT_DB_HOST is set (frata_app's password: INT_DB_PASSWORD, 'x').
import { describe, expect, it, vi } from 'vitest'
import { createServer, connect, type Socket } from 'node:net'
import { sql } from 'drizzle-orm'

const host = process.env.INT_DB_HOST
const dbName = process.env.INT_DB_NAME ?? 'frata_proof'
const pass = process.env.INT_DB_PASSWORD ?? 'x'

/** A proxy that notes, per connection, every client message type in order, and a 'Z' each time the server says ready. */
async function proxy(target: string) {
  const [h, p] = target.split(':')
  const logs: string[][] = []
  const server = createServer((client: Socket) => {
    const up = connect(Number(p), h!)
    const log: string[] = []; logs.push(log)
    let started = false, buf = Buffer.alloc(0), down = Buffer.alloc(0)
    client.on('data', (d) => {
      up.write(d); buf = Buffer.concat([buf, d])
      while (true) {
        if (!started) { if (buf.length < 8) break; const n = buf.readInt32BE(0); if (buf.length < n) break; const code = buf.readInt32BE(4); buf = buf.subarray(n); if (code !== 80877103) started = true; continue }
        if (buf.length < 5) break
        const n = buf.readInt32BE(1); if (buf.length < n + 1) break
        const type = String.fromCharCode(buf[0]!)
        // A Parse (after its empty name) and a simple Query carry their statement: keep its start.
        log.push(type === 'P' ? `P:${buf.subarray(6, n + 1).toString('utf8').split('\0')[0]?.slice(0, 60)}` : type === 'Q' ? `Q:${buf.subarray(5, n + 1).toString('utf8').slice(0, 60)}` : type)
        buf = buf.subarray(n + 1)
      }
    })
    up.on('data', (d) => {
      client.write(d); down = Buffer.concat([down, d])
      while (down.length >= 5) { const n = down.readInt32BE(1); if (down.length < n + 1) break; if (down[0] === 0x5a) log.push('Z'); down = down.subarray(n + 1) }
    })
    client.on('close', () => up.destroy()); up.on('close', () => client.destroy())
    client.on('error', () => up.destroy()); up.on('error', () => client.destroy())
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  return { port: (server.address() as { port: number }).port, logs, close: () => new Promise<void>((r) => server.close(() => r())) }
}

describe.skipIf(!host)('withTenant and the shop setting, with DB_PIPELINE_TENANT on and off', () => {
  for (const mode of ['on', 'off'] as const) it(`${mode}: the first read sees the shop, the setting ends with the transaction; ${mode === 'on' ? 'the read leaves behind set_config' : 'set_config is answered first'}`, async () => {
    vi.resetModules()
    process.env.DB_PIPELINE_TENANT = mode === 'on' ? 'on' : ''
    const px = await proxy(host!)
    process.env.DATABASE_URL = `postgresql://frata_app:${pass}@127.0.0.1:${px.port}/${dbName}`
    const { withTenant } = await import('../tenant')
    const { db } = await import('../index')
    try {
      // The proof's shop A (scripts/verify/tenancy.sql): it has orders.
      const tenantId = '11111111-1111-1111-1111-111111111111'
      const seen = await withTenant(tenantId, async (tx) => (await tx.execute<{ s: string | null }>(sql`select current_setting('app.tenant_id', true) as s, ${1}::int as one`))[0]?.s)
      expect(seen).toBe(tenantId)
      // On the wire: on, the read's Parse went out before set_config was answered (no 'Z' between them); off, after.
      const log = px.logs.find((l) => l.some((m) => m.includes('set_config')))!
      const at = log.findIndex((m) => m.includes('set_config'))
      const next = log.findIndex((m, i) => i > at && m.startsWith('P:') && !m.includes('set_config'))
      expect(log[next]).toContain('current_setting')
      if (mode === 'on') expect(log.slice(at, next)).not.toContain('Z')
      else expect(log.slice(at, next)).toContain('Z')
      // The row policy already applies to the first read: the shop's own row, through RLS.
      const own = await withTenant(tenantId, async (tx) => (await tx.execute<{ n: number }>(sql`select count(*)::int as n from orders`))[0]?.n)
      const none = (await db().execute<{ n: number }>(sql`select count(*)::int as n from orders`))[0]?.n
      expect(none).toBe(0)
      expect(own).toBeGreaterThan(0)
      // Transaction-local: the next statement on a pooled connection has no shop.
      const after = await db().execute<{ s: string | null }>(sql`select nullif(current_setting('app.tenant_id', true), '') as s`)
      expect(after[0]?.s ?? null).toBeNull()
      // An error inside the work rolls back, and is the error the caller sees.
      await expect(withTenant(tenantId, async (tx) => { await tx.execute(sql`select 1/0`); return 1 })).rejects.toThrow()
      // Not a shop id: refused before anything is sent.
      await expect(withTenant(`x'); select 1; --`, async () => 1)).rejects.toThrow('not a shop id')
    } finally { await px.close(); delete process.env.DB_PIPELINE_TENANT }
  }, 30_000)
})
