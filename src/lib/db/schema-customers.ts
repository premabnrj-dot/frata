// =============================================================================
// FILE: src/lib/db/schema-customers.ts — A SHOP'S OWN SHOPPERS (EkCode P1 task 3; ADR-0010: shaped for Messages M·1
// too). Tenant tables: grant, RLS and policy in drizzle/0088. One row per phone per shop — a guest and an EkCode
// shopper are the same row; `pairwise` is the shop's random EkCode id for them (never an account id). Sessions are
// the shop's own first-party sign-in (`__Host-shop_s`; only the token's sha256 is kept). Consents are per shop, per
// purpose, per channel and sender, with the notice version agreed to. Composite keys throughout, so no row can point
// at another shop's customer or order (tenancy review M4).
// =============================================================================

import { sql } from 'drizzle-orm'
import { check, foreignKey, index, pgTable, text, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { at, createdAt, id, tenants } from '@/lib/db/schema'
import { orders } from '@/lib/db/schema-orders'

export const shopCustomers = pgTable('shop_customers', {
  id: id(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  phone: text('phone').notNull(),
  name: text('name').notNull(),
  pairwise: uuid('pairwise'),
  source: text('source'),
  /** The store-import job that created this customer (Bring your store); its Undo may delete the row only while nothing else
   *  has touched it (a restrictive delete policy, drizzle). Null for every other writer. */
  importJobId: uuid('import_job_id'),
  createdAt: createdAt(),
}, (t) => [
  unique('shop_customers_tenant_id_key').on(t.tenantId, t.id),
  uniqueIndex('shop_customers_tenant_phone').on(t.tenantId, t.phone),
  uniqueIndex('shop_customers_tenant_pairwise').on(t.tenantId, t.pairwise).where(sql`${t.pairwise} is not null`),
  check('shop_customers_phone', sql`${t.phone} ~ '^[6-9][0-9]{9}$'`),
  check('shop_customers_name', sql`length(${t.name}) between 1 and 80`),
  // Who first wrote the row (first writer wins; later writers never change it): an EkCode sign-in, an email drop, a placed
  // order (Customers CM·1), a store import. Never proof the phone was checked: only an EkCode session is.
  check('shop_customers_source', sql`${t.source} is null or ${t.source} in ('ekcode', 'email', 'checkout', 'import')`),
])

export const customerSessions = pgTable('customer_sessions', {
  id: id(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  customerId: uuid('customer_id').notNull(),
  tokenDigest: text('token_digest').notNull(),
  /** The chosen address, sealed for this shop and this session; 24 h, then nulled. */
  prefillSealed: text('prefill_sealed'),
  prefillExpiresAt: at('prefill_expires_at'),
  /** EkCode's one-time token for "Save this address", sealed; used once after the order. */
  saveTokenSealed: text('save_token_sealed'),
  createdAt: createdAt(),
  expiresAt: at('expires_at').notNull(),
  revokedAt: at('revoked_at'),
}, (t) => [
  foreignKey({ name: 'customer_sessions_customer_fk', columns: [t.tenantId, t.customerId], foreignColumns: [shopCustomers.tenantId, shopCustomers.id] }).onDelete('cascade'),
  uniqueIndex('customer_sessions_tenant_token').on(t.tenantId, t.tokenDigest),
  index('customer_sessions_expiry').on(t.expiresAt),
])

export const CONSENT_PURPOSES = ['order_updates', 'marketing_whatsapp', 'marketing_email'] as const

export const customerConsents = pgTable('customer_consents', {
  id: id(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  customerId: uuid('customer_id').notNull(),
  purpose: text('purpose').notNull(),
  channel: text('channel').notNull(),
  sender: text('sender').notNull(),
  /** "Updates for this order" names its order; a standing consent has none. */
  orderId: uuid('order_id'),
  noticeVersion: text('notice_version').notNull(),
  /** An email consent: the address that proved it (a link sent to it), as the shop's keyed hash (src/lib/email/hash.ts),
   *  so a sender can tell which inbox agreed; never the address. */
  addressHash: text('address_hash'),
  givenAt: at('given_at').notNull().defaultNow(),
  withdrawnAt: at('withdrawn_at'),
}, (t) => [
  foreignKey({ name: 'customer_consents_customer_fk', columns: [t.tenantId, t.customerId], foreignColumns: [shopCustomers.tenantId, shopCustomers.id] }).onDelete('cascade'),
  foreignKey({ name: 'customer_consents_order_fk', columns: [t.tenantId, t.orderId], foreignColumns: [orders.tenantId, orders.id] }).onDelete('cascade'),
  index('customer_consents_customer').on(t.tenantId, t.customerId),
  uniqueIndex('customer_consents_live_address').on(t.tenantId, t.purpose, t.addressHash).where(sql`${t.withdrawnAt} is null and ${t.addressHash} is not null`),
  check('customer_consents_address', sql`${t.addressHash} is null or ${t.addressHash} ~ '^[a-z][a-z0-9]{0,7}:[0-9a-f]{64}$'`),
  check('customer_consents_purpose', sql`${t.purpose} in ('order_updates', 'marketing_whatsapp', 'marketing_email')`),
  check('customer_consents_channel', sql`${t.channel} in ('whatsapp', 'email')`),
  check('customer_consents_sender', sql`${t.sender} in ('shop', 'ekcode')`),
  check('customer_consents_version', sql`${t.noticeVersion} ~ '^[a-z-]+@[0-9]+$'`),
])
