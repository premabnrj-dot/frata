import 'server-only'
import { and, eq, isNull, sql } from 'drizzle-orm'
import type { Tx } from '@/lib/db'
import { placedSql } from '@/lib/db/order-predicates'
import { shopCustomers } from '@/lib/db/schema-customers'
import { orders } from '@/lib/db/schema-orders'
import { errName } from '@/lib/log'

// =============================================================================
// FILE: src/lib/customers/link.ts — A PLACED ORDER BELONGS TO ITS PHONE'S CUSTOMER (Customers CM·1, plan
// docs/plans/2026-11-29-customers.md task 2). Called inside the transaction that makes an order placed: COD at placement
// (place.ts), online when paid (payment.ts markPaid) or switched to COD (payment.ts). An online order never paid never
// creates a customer, so the 90-day erase of abandoned orders (erase.ts) leaves none behind (an EkCode sign-in may still
// link one: its customer already exists, linkCustomer in queries/customers.ts).
// One writer per field: the row is created with this order's name when the phone is new; an existing row (EkCode, an
// earlier order, an import) is never changed — not its name, `pairwise` or `source`. Linking says nothing about whether
// the phone was verified: only an EkCode session proves that.
// =============================================================================

/** The name a customer row starts with: the order's, trimmed and cut to the column's 80, or "Shopper". */
export const startingName = (name: string) => (name.replace(/\s+/g, ' ').trim() || 'Shopper').slice(0, 80)

/** Links the order to its phone's customer, creating the customer the first time. A no-op for an order not yet placed,
 *  already linked, or erased (no phone). Returns the customer id, or null. Runs in a savepoint: a link that fails is
 *  logged and undone on its own, and never takes the order (or the payment) down with it; the backfill links it later. */
export async function linkPlacedOrder(tx: Tx, tenantId: string, orderId: string): Promise<string | null> {
  try { return await tx.transaction((sp) => linkIn(sp as unknown as Tx, tenantId, orderId)) } catch (e) { console.error('[customers] link', errName(e)); return null }
}

async function linkIn(tx: Tx, tenantId: string, orderId: string): Promise<string | null> {
  const [o] = await tx.select({ phone: orders.phone, name: orders.customerName, customerId: orders.customerId, placed: sql<boolean>`${placedSql()}` })
    .from(orders).where(and(eq(orders.tenantId, tenantId), eq(orders.id, orderId)))
  if (!o || !o.placed || !/^[6-9][0-9]{9}$/.test(o.phone)) return null
  if (o.customerId) return o.customerId
  await tx.insert(shopCustomers).values({ tenantId, phone: o.phone, name: startingName(o.name), source: 'checkout' })
    .onConflictDoNothing({ target: [shopCustomers.tenantId, shopCustomers.phone] })
  const [c] = await tx.select({ id: shopCustomers.id }).from(shopCustomers).where(and(eq(shopCustomers.tenantId, tenantId), eq(shopCustomers.phone, o.phone)))
  if (!c) return null
  await tx.update(orders).set({ customerId: c.id }).where(and(eq(orders.tenantId, tenantId), eq(orders.id, orderId), isNull(orders.customerId)))
  return c.id
}
