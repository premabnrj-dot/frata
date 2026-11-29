import 'server-only'
import { and, eq, gt, inArray, isNull, or, sql } from 'drizzle-orm'
import { IMPORTS_PER_DAY } from '@/domains/catalogue/import/limits'
import { PAST_ORDER_KEEP_MS, readCustomers, readPastOrders, type FileKind, type Platform } from '@/domains/import/store'
import type { Tx } from '@/lib/db'
import { shopCustomers } from '@/lib/db/schema-customers'
import { importJobs, importRows, pastOrders } from '@/lib/db/schema-imports'
import { deleteDrafts } from '@/lib/catalogue/import-drafts'
import { Refused, type Job } from '@/lib/catalogue/imports'
import { costsVisibleIn, hasOwnerHeldIn, hasOwnerIn } from '@/lib/queries/settings'
import type { MemberRole } from '@/domains/tenancy/roles'
import { holds, importsPeople } from '@/domains/tenancy/roles'
import { withTenant } from '@/lib/db/tenant'

// =============================================================================
// FILE: src/lib/import/store.ts — BRING YOUR STORE'S WRITES FOR CUSTOMERS AND PAST ORDERS (SI·1, plan
// docs/plans/2026-11-29-store-import.md tasks 1, 2, 3, 5, 8), each inside the caller's asMember transaction. Products keep the
// product importer (lib/catalogue/imports.ts); these two kinds share its job table, one running job a shop, and its order of
// chunks, but never its re-read of earlier chunks (nothing carries over: a phone or an order name settles by the database's
// own key) and never keep cells: import_rows hold only rows to fix, by row number, with words that never quote a cell.
// Who: shop.import, a partner only before handover, never a support visit — checked again in every chunk's transaction.
// Nothing becomes consent: no customer_consents row is ever written here (DPDP, owner 2026-11-29).
// =============================================================================

export type StoreKind = Exclude<FileKind, 'products'>
export type StoreWho = { tenantId: string; userId: string; email: string | null; supportSessionId: string | null; role: string }

/** The shop.import rule beyond its role list: a partner only while the store has no owner; never a support visit. */
export async function mayImportPeople(tx: Tx, who: StoreWho): Promise<string | null> {
  if (who.supportSessionId) return 'Frrata support can’t import customers or past orders. The store’s owner or a Manager can.'
  if (!holds(who.role, 'shop.import')) return 'The store’s owner or a Manager imports customers and past orders.'
  // hasOwnerHeldIn only matters for a partner, but it is cheap and keeps the one rule (importsPeople) whole.
  return importsPeople(who.role, await hasOwnerHeldIn(tx, who.tenantId), false) ? null : 'The store’s owner or a Manager imports customers and past orders now.'
}

export type StoreStart = { kind: StoreKind; platform: Platform; fileName: string; hash: string; headers: string[]; chunks: number; planned: number; runId: string | null }

export async function startStoreJob(tx: Tx, who: StoreWho, input: StoreStart, now: Date): Promise<{ job: Job; resumed: boolean }> {
  const no = await mayImportPeople(tx, who)
  if (no) throw new Refused(no)
  const { tenantId } = who
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'import:' + tenantId}))`)
  const [running] = await tx.select().from(importJobs).where(and(eq(importJobs.tenantId, tenantId), isNull(importJobs.finishedAt)))
  if (running) {
    if (running.fileHash !== input.hash || running.kind !== input.kind) throw new Refused(`Finish or stop the import of ${running.fileName} first.`)
    return { job: running, resumed: true }
  }
  const [done] = await tx.select({ id: importJobs.id }).from(importJobs)
    .where(and(eq(importJobs.tenantId, tenantId), eq(importJobs.fileHash, input.hash), eq(importJobs.update, false)))
  if (done) throw new Refused('You imported this file already.')
  // The daily cap counts runs (a run's first job), not files: one Bring your store run is one import (speed review).
  if (!input.runId) {
    const [day] = await tx.select({ n: sql<number>`count(*)::int` }).from(importJobs)
      .where(and(eq(importJobs.tenantId, tenantId), gt(importJobs.createdAt, new Date(now.getTime() - 86_400_000)), or(isNull(importJobs.runId), eq(importJobs.runId, importJobs.id))))
    if ((day?.n ?? IMPORTS_PER_DAY) >= IMPORTS_PER_DAY) throw new Refused(`Up to ${IMPORTS_PER_DAY} imports a day. Try again tomorrow.`)
  } else {
    // A run continues only from its own first job: this shop's, started in the last day, not undone (security review: a
    // caller naming any old job would skip the daily cap).
    const [run] = await tx.select({ id: importJobs.id }).from(importJobs).where(and(eq(importJobs.tenantId, tenantId), eq(importJobs.id, input.runId),
      isNull(importJobs.runId), isNull(importJobs.draftsDeletedAt), gt(importJobs.createdAt, new Date(now.getTime() - 86_400_000))))
    if (!run) throw new Refused('This import has ended. Start again from your files.')
  }
  const [job] = await tx.insert(importJobs).values({
    tenantId, fileName: input.fileName, fileHash: input.hash, source: input.platform, kind: input.kind, runId: input.runId,
    mapping: { source: input.platform, headers: input.headers, fields: input.headers.map(() => null) }, chunks: input.chunks, planned: input.planned,
    startedBy: who.userId, startedByEmail: who.email, supportSessionId: null,
  }).returning()
  return { job: job!, resumed: false }
}

export type StoreChunkResult = { next: number; done: boolean; added: number; leftOut: number; inShop: number; older: number }

/** The job's next chunk, read again by the same pure rules and written; a chunk sent again is a no-op. */
export async function writeStoreChunk(tx: Tx, who: StoreWho, jobId: string, n: number, rows: { n: number; cells: string[] }[], now: Date): Promise<StoreChunkResult> {
  const no = await mayImportPeople(tx, who)
  if (no) throw new Refused(no)
  const { tenantId } = who
  const [job] = await tx.select().from(importJobs).where(and(eq(importJobs.tenantId, tenantId), eq(importJobs.id, jobId))).for('update')
  if (!job || (job.kind !== 'customers' && job.kind !== 'past_orders')) throw new Refused('This import isn’t in your store.')
  const counts = (j: Job, older = 0): StoreChunkResult => ({ next: j.nextChunk, done: !!j.finishedAt, added: j.added, leftOut: j.leftOut, inShop: j.inShop, older })
  if (n < job.nextChunk) return counts(job)
  if (job.finishedAt) throw new Refused('This import has ended.')
  if (n > job.nextChunk || n >= job.chunks) throw new Refused('This part of the file came out of order. Choose the file again.')
  const headers = job.mapping.headers
  if (rows.some((r) => r.cells.length !== headers.length)) throw new Refused('This part of the file doesn’t match its columns. Choose the file again.')
  const platform = job.source as Platform
  // Never more than the file's check counted (security review): a chunk that would write past it is refused.
  const over = (valid: number) => { if (job.added + job.inShop + valid > job.planned) throw new Refused('This file is larger than its check. Choose the file again.') }

  let added = 0, inShop = 0, older = 0
  let problems: { row: number; column: string; message: string }[]
  if (job.kind === 'customers') {
    const read = readCustomers(platform, headers, rows)
    over(read.customers.length)
    problems = read.problems
    if (read.customers.length) {
      const made = await tx.insert(shopCustomers).values(read.customers.map((c) => ({ tenantId, phone: c.phone, name: c.name, source: 'import', importJobId: jobId })))
        .onConflictDoNothing({ target: [shopCustomers.tenantId, shopCustomers.phone] }).returning({ id: shopCustomers.id })
      added = made.length; inShop = read.customers.length - made.length
    }
  } else {
    const read = readPastOrders(headers, rows, now)
    over(read.orders.length)
    problems = read.problems; older = read.older
    if (read.orders.length) {
      const made = await tx.insert(pastOrders).values(read.orders.map((o) => ({ tenantId, jobId, source: platform, orderName: o.orderName, phone: o.phone, placedAt: new Date(o.placedAt), cod: o.cod, outcome: o.outcome })))
        .onConflictDoNothing({ target: [pastOrders.tenantId, pastOrders.source, pastOrders.orderName] }).returning({ id: pastOrders.id })
      added = made.length; inShop = read.orders.length - made.length
    }
  }
  if (problems.length) await tx.insert(importRows).values(problems.map((p) => ({ tenantId, jobId, n: p.row, key: `row:${p.row}`, cells: null, errors: [{ column: p.column, message: p.message }] })))
    .onConflictDoNothing()
  const last = n + 1 === job.chunks
  const [after] = await tx.update(importJobs).set({
    nextChunk: n + 1, added: sql`${importJobs.added} + ${added}`, leftOut: sql`${importJobs.leftOut} + ${problems.length + older}`, inShop: sql`${importJobs.inShop} + ${inShop}`,
    updatedAt: now, ...(last ? { finishedAt: now } : {}),
  }).where(and(eq(importJobs.tenantId, tenantId), eq(importJobs.id, jobId))).returning()
  return counts(after!, older)
}

export type UndoResult = { products: { deleted: number; kept: number }; customers: { deleted: number; kept: number }; pastOrders: number; photos: { base: string; widths: number[] }[] }

/**
 * Undo one Bring your store run: its drafts (the product importer's own delete rule), its past orders, and the customers it
 * created that nothing has touched since (the database's restrictive policy keeps the rest: signed in, ordered, consented).
 * Scoped by the member's tenant and the run, re-read and locked; never a list of ids from the browser.
 */
export async function undoRun(tx: Tx, who: StoreWho, runId: string, now: Date): Promise<UndoResult | null> {
  const no = await mayImportPeople(tx, who)
  if (no) throw new Refused(no)
  const { tenantId } = who
  const jobs = await tx.select().from(importJobs).where(and(eq(importJobs.tenantId, tenantId), or(eq(importJobs.id, runId), eq(importJobs.runId, runId)))).for('update')
  if (!jobs.length) return null
  const out: UndoResult = { products: { deleted: 0, kept: 0 }, customers: { deleted: 0, kept: 0 }, pastOrders: 0, photos: [] }
  for (const j of jobs.filter((x) => x.kind === 'products' && !x.draftsDeletedAt)) {
    const d = await deleteDrafts(tx, tenantId, j.id, now)
    if (d) { out.products.deleted += d.deleted; out.products.kept += d.kept; out.photos.push(...d.photos) }
  }
  const ids = jobs.map((j) => j.id)
  const po = await tx.delete(pastOrders).where(and(eq(pastOrders.tenantId, tenantId), inArray(pastOrders.jobId, ids))).returning({ id: pastOrders.id })
  out.pastOrders = po.length
  const mine = await tx.select({ n: sql<number>`count(*)::int` }).from(shopCustomers).where(and(eq(shopCustomers.tenantId, tenantId), inArray(shopCustomers.importJobId, ids)))
  const gone = await tx.delete(shopCustomers).where(and(eq(shopCustomers.tenantId, tenantId), inArray(shopCustomers.importJobId, ids))).returning({ id: shopCustomers.id })
  out.customers = { deleted: gone.length, kept: (mine[0]?.n ?? 0) - gone.length }
  await tx.update(importJobs).set({ fileHash: null, draftsDeletedAt: now, updatedAt: now, finishedAt: sql`coalesce(${importJobs.finishedAt}, ${now.toISOString()}::timestamptz)` })
    .where(and(eq(importJobs.tenantId, tenantId), inArray(importJobs.id, ids)))
  await tx.update(importRows).set({ cells: null }).where(and(eq(importRows.tenantId, tenantId), inArray(importRows.jobId, ids), sql`${importRows.cells} is not null`))
  return out
}

/** Past orders placed more than two years ago go (the daily erase; spec § DPDP). */
export async function erasePastOrders(tx: Tx, tenantId: string, now: Date): Promise<number> {
  const before = new Date(now.getTime() - PAST_ORDER_KEEP_MS)
  const r = await tx.delete(pastOrders).where(and(eq(pastOrders.tenantId, tenantId), sql`${pastOrders.placedAt} < ${before.toISOString()}::timestamptz`)).returning({ id: pastOrders.id })
  return r.length
}

/** The daily cron's call: one shop's old past orders, in that shop's own transaction. */
export const erasePastOrdersOf = (tenantId: string, now: Date) => withTenant(tenantId, (tx) => erasePastOrders(tx, tenantId, now))

/** Whether this member may open Bring your store (the page asks; every write asks again in its own transaction). */
export const mayBringStore = (tenantId: string, role: MemberRole, supportSessionId: string | null) =>
  withTenant(tenantId, async (tx) => {
    const [owner, costs] = await Promise.all([hasOwnerIn(tx, tenantId), costsVisibleIn(tx, tenantId, role)])
    return { may: importsPeople(role, owner, !!supportSessionId), costs }
  })

