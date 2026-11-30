import 'server-only'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { sql } from 'drizzle-orm'
import { z } from 'zod'
import type { StaffOk } from '@/lib/auth/require-staff'
import { adminDb } from '@/lib/db/admin'
import { errName } from '@/lib/log'

// =============================================================================
// FILE: src/lib/admin/speed-extra.ts — TWO READS ADMIN › SPEED NEEDS BESIDE src/lib/admin/speed.ts (plan 2026-11-29-speed 0·12).
//
//   foreignKeysWithoutIndex(staff)  → number | null   public-schema foreign keys no index starts with (Supabase's lint 0001,
//                                                    counted from the catalog; null when it can't be read). Kept 10 minutes
//                                                    per instance: it is the same for every staff member.
//   labPages()                      → LabPages | null  the lab's per-page breakdown, written by `npm run speed` (lane T, 0·6)
//                                                    to docs/research/2026-11-29-speed/lab-pages.json:
//                                                    { ran: ISO, pages: { "<surface>:<route>": { parts: { auth, access,
//                                                    connect, database, render }, statements, repeated, transactions,
//                                                    firstLoadKb, budgetKb } } }  (ms; kB). No file (production never has
//                                                    one): null, and the panel leaves its breakdown out.
// =============================================================================

let keysMemo: { until: number; value: number } | null = null

export async function foreignKeysWithoutIndex(staff: StaffOk): Promise<number | null> {
  void staff
  if (keysMemo && keysMemo.until > Date.now()) return keysMemo.value
  try {
    const rows = await adminDb().execute<{ n: number }>(sql`
      select count(*)::int as n from pg_catalog.pg_constraint c
      join pg_catalog.pg_class t on t.oid = c.conrelid join pg_catalog.pg_namespace s on s.oid = t.relnamespace
      where c.contype = 'f' and s.nspname = 'public'
        and not exists (select 1 from pg_catalog.pg_index i where i.indrelid = c.conrelid
          and (i.indkey::int2[])[0:pg_catalog.array_length(c.conkey, 1) - 1] @> c.conkey)`) as unknown as { n: number }[]
    const value = Number(rows[0]?.n)
    if (!Number.isFinite(value)) return null
    keysMemo = { until: Date.now() + 10 * 60_000, value }
    return value
  } catch (e) {
    console.error('[speed] foreign keys', errName(e))
    return null
  }
}

const Part = z.number().nonnegative()
const LabZ = z.object({
  ran: z.string(),
  pages: z.record(z.string(), z.object({
    parts: z.object({ auth: Part, access: Part, connect: Part, database: Part, render: Part }),
    statements: z.number().int().nonnegative(), repeated: z.number().int().nonnegative(), transactions: z.number().int().nonnegative(),
    firstLoadKb: z.number().nonnegative(), budgetKb: z.number().nonnegative(),
  })),
})
export type LabPages = z.infer<typeof LabZ>

export const LAB_FILE = join(process.cwd(), 'docs', 'research', '2026-11-29-speed', 'lab-pages.json')

export async function labPages(): Promise<LabPages | null> {
  try { return LabZ.parse(JSON.parse(await readFile(LAB_FILE, 'utf8'))) } catch { return null }
}
