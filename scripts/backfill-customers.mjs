#!/usr/bin/env node
// =============================================================================
// FILE: scripts/backfill-customers.mjs — Customers CM·1 task 3 (docs/plans/2026-11-29-customers.md). Links every PLACED,
// non-erased order that has no customer yet to its phone's customer, creating the customer the first time with that
// phone's latest order's name. Idempotent: a run that finds nothing changes nothing. Never changes an existing customer
// (EkCode's name, pairwise and source stay). Runs after the build that links new orders is live, then once more.
//   node scripts/backfill-customers.mjs --print            prints one batch's SQL (for the Supabase API: run it until
//                                                          it reports 0 linked)
//   ADMIN_URL=postgres://... node scripts/backfill-customers.mjs   runs batches per shop against a database
//   ADMIN_URL=postgres://... node scripts/backfill-customers.mjs --check   counts placed orders still unlinked
// Placed is placedSql's meaning (src/lib/db/order-predicates.ts): not an online order without payment or a switch to COD.
// =============================================================================
import postgres from 'postgres'

const BATCH = 5000
const PLACED = `not (o.payment_method = 'prepaid' and o.paid_at is null and o.switched_to_cod_at is null)`
const WANTED = `o.customer_id is null and o.erased_at is null and o.phone ~ '^[6-9][0-9]{9}$' and ${PLACED}`

/** One batch for one shop (or every shop when tenant is null): customers first, then up to BATCH orders linked. */
export const batchSql = (tenant) => {
  if (tenant !== null && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(tenant)) throw new Error('a shop id is a uuid')
  const shop = tenant ? `and o.tenant_id = '${tenant}'` : ''
  return `with wanted as (
  select o.id, o.tenant_id, o.phone from orders o where ${WANTED} ${shop} order by o.placed_at limit ${BATCH}
), made as (
  insert into shop_customers (tenant_id, phone, name, source)
  select distinct on (o.tenant_id, o.phone) o.tenant_id, o.phone, left(coalesce(nullif(btrim(regexp_replace(o.customer_name, '\\s+', ' ', 'g')), ''), 'Shopper'), 80), 'checkout'
  from orders o join (select distinct tenant_id, phone from wanted) w on w.tenant_id = o.tenant_id and w.phone = o.phone
  where o.erased_at is null and ${PLACED}
  order by o.tenant_id, o.phone, o.placed_at desc
  on conflict (tenant_id, phone) do nothing
  returning id, tenant_id, phone
), owners as (
  -- A statement can't read the rows its own insert made, so the new ones come from its returning.
  select id, tenant_id, phone from made
  union all select c.id, c.tenant_id, c.phone from shop_customers c join (select distinct tenant_id, phone from wanted) w on w.tenant_id = c.tenant_id and w.phone = c.phone
), linked as (
  update orders o set customer_id = c.id from wanted w join owners c on c.tenant_id = w.tenant_id and c.phone = w.phone
  where o.tenant_id = w.tenant_id and o.id = w.id and o.customer_id is null
  returning 1
)
select (select count(*) from made) as customers_made, (select count(*) from linked) as orders_linked;`
}

export const PLACED_SQL = PLACED
export const checkSql = `select count(*)::int as unlinked from orders o where ${WANTED};`

const args = process.argv.slice(2)
if (args.includes('--print')) { console.log(batchSql(null)); process.exit(0) }
if (process.argv[1]?.endsWith('backfill-customers.mjs')) {
  const url = process.env.ADMIN_URL
  if (!url) { console.error('ADMIN_URL is required (a role that bypasses row security), or use --print'); process.exit(2) }
  const sql = postgres(url, { max: 1, onnotice: () => {} })
  try {
    if (args.includes('--check')) { const [r] = await sql.unsafe(checkSql); console.log(`placed orders without a customer: ${r.unlinked}`); process.exit(r.unlinked ? 1 : 0) }
    const shops = await sql`select distinct tenant_id from orders o where o.customer_id is null and o.erased_at is null`
    let made = 0, linked = 0
    for (const { tenant_id: t } of shops) {
      for (;;) {
        // The (tenant, phone) join is the tenant boundary; every statement names the shop.
        const [r] = await sql.unsafe(batchSql(t))
        made += Number(r.customers_made); linked += Number(r.orders_linked)
        if (Number(r.orders_linked) < BATCH) break
      }
    }
    console.log(`customers made ${made}, orders linked ${linked}`)
  } finally { await sql.end() }
}
