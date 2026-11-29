'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { CHUNK_BYTES } from '@/domains/catalogue/import/limits'
import { CAPABILITIES } from '@/domains/tenancy/roles'
import { asMember } from '@/lib/auth/as-member'
import { memberAudit } from '@/lib/auth/member-audit'
import { Refused } from '@/lib/catalogue/imports'
import { removePhotoFiles } from '@/lib/catalogue/photo-files'
import { startStoreJob, undoRun, writeStoreChunk, type StoreChunkResult, type StoreWho, type UndoResult } from '@/lib/import/store'
import { errName } from '@/lib/log'

// =============================================================================
// Bring your store (SI·1; plan docs/plans/2026-11-29-store-import.md tasks 2, 5, 8). The browser reads each file and sends
// customers and past orders in chunks (products go through Products › Import's own actions); every rule runs again on the
// server (lib/import/store.ts). Who: shop.import, a partner only before handover, never a support visit — asked again in
// every transaction. The tenant is the member's, never the file's; ids from the browser are only looked up within it.
//
// | Action          | Who         | Does                                                                  |
// |-----------------|-------------|-----------------------------------------------------------------------|
// | startStoreFile  | shop.import | a job for a customers or past-orders file (in a run), or resumes it   |
// | storeFileChunk  | shop.import | the job's next chunk, read again and written                          |
// | undoStoreRun    | shop.import | the run's drafts, past orders and untouched customers go              |
// =============================================================================

type Fail = { ok: false; error: string }
const IMPORTERS = CAPABILITIES['shop.import']
const Cell = z.string().max(200)
const Start = z.object({
  kind: z.enum(['customers', 'past_orders']), platform: z.enum(['shopify', 'woocommerce']), fileName: z.string().trim().min(1).max(200), hash: z.string().regex(/^[0-9a-f]{64}$/),
  headers: z.array(Cell).min(1).max(20), chunks: z.number().int().min(1).max(1000), planned: z.number().int().min(0).max(100_000), runId: z.uuid().nullable(),
}).strict().refine((s) => s.kind === 'customers' || s.platform === 'shopify')
const Chunk = z.object({ jobId: z.uuid(), n: z.number().int().min(0).max(999), rows: z.array(z.object({ n: z.number().int().min(2).max(100_000), cells: z.array(Cell).max(20) }).strict()).min(1).max(2_000) }).strict()
const RunId = z.uuid()
const encoder = new TextEncoder()
const whoOf = (auth: { membership: { tenantId: string; role: string; supportSessionId: string | null }; userId: string; email: string | null }): StoreWho =>
  ({ tenantId: auth.membership.tenantId, userId: auth.userId, email: auth.email, supportSessionId: auth.membership.supportSessionId, role: auth.membership.role })

const said = (where: string, err: unknown, fallback: string): Fail => {
  if (err instanceof Refused) return { ok: false, error: err.reason }
  const why = errName(err)
  if (why.includes('import_jobs_one_running')) return { ok: false, error: 'Another import is running in your store. Finish or stop it first.' }
  if (why.includes('import_jobs_file')) return { ok: false, error: 'You imported this file already.' }
  console.error(`[${where}]`, why)
  return { ok: false, error: fallback }
}

export async function startStoreFile(input: unknown): Promise<{ ok: true; jobId: string; next: number; chunks: number } | Fail> {
  const p = Start.safeParse(input)
  if (!p.success) return { ok: false, error: 'This file’s check did not come through. Choose the file again.' }
  try {
    const r = await asMember(IMPORTERS, { action: 'store.import.start', target: p.data.kind }, async (tx, auth) => {
      const started = await startStoreJob(tx, whoOf(auth), p.data, new Date())
      if (!started.resumed) await memberAudit(tx, auth, 'store.import.start', started.job.id)
      return started
    })
    if (!r.ok) return { ok: false, error: r.error }
    return { ok: true, jobId: r.value.job.id, next: r.value.job.nextChunk, chunks: r.value.job.chunks }
  } catch (err) {
    return said('startStoreFile', err, 'We couldn’t start the import. Nothing was changed.')
  }
}

export async function storeFileChunk(input: unknown): Promise<({ ok: true } & StoreChunkResult) | Fail> {
  let size = Infinity
  try { size = encoder.encode(JSON.stringify(input)).length } catch { /* not JSON: refused below */ }
  if (size > CHUNK_BYTES) return { ok: false, error: 'This part of the file is too large. Choose the file again.' }
  const p = Chunk.safeParse(input)
  if (!p.success) return { ok: false, error: 'This part of the file did not come through. Choose the file again.' }
  try {
    const r = await asMember(IMPORTERS, { action: 'store.import.chunk', target: p.data.jobId, detail: { chunk: p.data.n, rows: p.data.rows.length } }, async (tx, auth) => {
      const out = await writeStoreChunk(tx, whoOf(auth), p.data.jobId, p.data.n, p.data.rows, new Date())
      if (out.done && out.next === p.data.n + 1) await memberAudit(tx, auth, 'store.import.done', p.data.jobId)
      return out
    })
    if (!r.ok) return { ok: false, error: r.error }
    return { ok: true, ...r.value }
  } catch (err) {
    return said('storeFileChunk', err, 'We couldn’t import this part. Nothing from it was saved. Try again.')
  }
}

export async function undoStoreRun(runId: unknown): Promise<({ ok: true } & UndoResult) | Fail> {
  const id = RunId.safeParse(runId)
  if (!id.success) return { ok: false, error: 'That import isn’t in your store.' }
  try {
    const r = await asMember(IMPORTERS, { action: 'store.import.undo', target: id.data }, async (tx, auth) => {
      const out = await undoRun(tx, whoOf(auth), id.data, new Date())
      if (out) await memberAudit(tx, auth, 'store.import.undo', id.data)
      return out
    })
    if (!r.ok) return { ok: false, error: r.error }
    if (!r.value) return { ok: false, error: 'That import isn’t in your store.' }
    await removePhotoFiles(r.tenantId, r.value.photos, 'undoStoreRun')
    revalidatePath('/console', 'layout')
    return { ok: true, ...r.value }
  } catch (err) {
    return said('undoStoreRun', err, 'We couldn’t undo the import. Nothing was changed.')
  }
}
