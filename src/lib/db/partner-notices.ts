import 'server-only'
import { sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { partnerNoticeWords, type PartnerNoticeKind, type PartnerNoticeWords } from '@/domains/partners/notices'

// =============================================================================
// FILE: src/lib/db/partner-notices.ts — A PARTNER'S NOTICES (D·1, docs/plans/2026-12-02-partner-notices.md).
// Platform scope, no tenant: every call reads or writes only the caller's own rows, through the definers in
// drizzle/0204 (app_partner_notices, app_partner_notices_unread, app_partner_notices_read) — never a partner id,
// never withTenant. Lives beside src/lib/db/partners.ts, not src/lib/queries/ (check:tenant's PLATFORM_SCOPE
// allows the raw connection only under src/lib/db/; src/lib/queries/ is tenant-scoped reads only).
// =============================================================================

export type PartnerNoticeRow = { id: string; kind: PartnerNoticeKind; tenantId: string | null; href: string | null; at: Date; read: boolean } & PartnerNoticeWords

type Row = { id: string; kind: string; tenant_id: string | null; client: string; detail: string; href: string | null; created_at: string; read_at: string | null }

/** The caller's own notices, newest 50, worded here from the stored facts — never stored twice (mirrors
 *  src/lib/queries/notices.ts's listNotices). */
export async function listPartnerNotices(uid: string): Promise<PartnerNoticeRow[]> {
  const rows = await db().execute<Row>(sql`select * from app_partner_notices(${uid}::uuid)`)
  return rows.map((r) => {
    const kind = r.kind as PartnerNoticeKind
    return { id: r.id, kind, tenantId: r.tenant_id, href: r.href, at: new Date(r.created_at), read: r.read_at !== null,
      ...partnerNoticeWords({ kind, client: r.client, detail: r.detail }) }
  })
}

/** Unread count, capped at 10 (the bell shows "9+", the merchant pattern). */
export async function unreadPartnerNotices(uid: string): Promise<number> {
  const [row] = await db().execute<{ app_partner_notices_unread: number }>(sql`select app_partner_notices_unread(${uid}::uuid)`)
  return row?.app_partner_notices_unread ?? 0
}

/** Marks these notices read for this caller; only their own rows can be marked (checked server-side in the definer). */
export async function markPartnerNoticesRead(uid: string, ids: string[]): Promise<void> {
  if (!ids.length) return
  await db().execute(sql`select app_partner_notices_read(${uid}::uuid, ${`{${ids.slice(0, 100).join(',')}}`}::uuid[])`)
}

export type PartnerNoticeMailRow = { id: string; kind: PartnerNoticeKind; client: string; detail: string; email: string | null }
type ClaimRow = { id: string; kind: string; client: string; detail: string; href: string | null; email: string | null }

/** The sender's claim/done pair (mirrors src/lib/db/partner-credits.ts's noticesClaim/noticeDone): the address is
 *  resolved here, at claim time, from the live membership — never stored on the row, and null when the recipient
 *  is no longer live or accepted (security review S5: a notice queued while they were live still sends nothing
 *  once they're gone by the time the drain runs). */
export const partnerNoticeMail = {
  async claim(limit: number, skip: string[] = []): Promise<PartnerNoticeMailRow[]> {
    const rows = await db().execute<ClaimRow>(sql`select * from partner_notices_claim(${limit}, ${`{${skip.join(',')}}`}::uuid[])`)
    return rows.map((r) => ({ id: r.id, kind: r.kind as PartnerNoticeKind, client: r.client, detail: r.detail, email: r.email }))
  },
  async done(id: string, ok: boolean, error: string | null): Promise<void> {
    await db().execute(sql`select partner_notices_mail_done(${id}::uuid, ${ok}, ${error})`)
  },
}
