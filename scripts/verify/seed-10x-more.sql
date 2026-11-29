-- 10× FESTIVE SEED, ENRICHED (speed plan 0·0, database lane 2026-11-29): run AFTER seed-10x.sql on the same throwaway
-- database. The stock seed has no order events, no catalogue and no linked customers, so the reads that walk them
-- (Analytics' restocked and credit subplans, Customers, the shop's catalogue) looked fast on it and were not.
--   psql .../frata_speed -f scripts/verify/seed-10x.sql -f scripts/verify/seed-10x-more.sql
--   SPEED=1 INT_DB_HOST=localhost:<port> npx vitest run analytics-speed
-- Adds: 498 more shops (500 in all) with 300 orders, 30 products × 3 variants × 2 images each; shop A's catalogue
-- (600 products × 5 variants × 5 images, 20 collections) with its order lines pointed at it; 150k customers for A, every
-- order linked by phone; 450k order events for A (3 per order); outbox 303k rows across shops (3k due); 200k webhook
-- events (500 waiting); then returns: came-back events (some restocked) and credit notes with lines.
-- Baseline measured on it (database lane, before 3·1–3·3): Analytics 7 days 1,068 ms, 30 days ~1.8 s (budget 1 s).
\set ON_ERROR_STOP 1
select setseed(0.17);
-- 498 more shops, each with 300 orders and 30 products: the shared tables' shape at 500 tenants
insert into tenants (id, slug, name) select ('cccccccc-0000-0000-0000-'||lpad(g::text,12,'0'))::uuid, 'shop'||g, 'Shop '||g from generate_series(1,498) g;
insert into tenant_domains (host, tenant_id) select slug||'.frrata.shop', id from tenants;
insert into members (tenant_id, user_id, role) select id, gen_random_uuid(), 'owner' from tenants;
insert into orders (tenant_id, number, payment_method, subtotal, total, pincode, phone, checkout, placed_at, confirmed_at, shipped_at, delivered_at, gst_total, customer_name)
select t.id, g, case when g%3=0 then 'prepaid' else 'cod' end, 100000, 100000, '560001', '9876543210', '{}', now() - (random()*interval '180 days'), now() - (random()*interval '170 days'),
  case when g%2=0 then now() - interval '100 days' end, case when g%4=0 then now()-interval '90 days' end, 0, 'Shopper '||g
from tenants t, generate_series(1,300) g where t.slug like 'shop%';
-- catalogue: A 600 products × 5 variants × 5 images; the small shops 30 × 3 × 2
insert into products (tenant_id, handle, title, description, status, published_at, options, option_values, tags)
select 'aaaaaaaa-0000-0000-0000-000000000001', 'kurta-'||g, 'Kurta '||g, repeat('Cotton kurta. ', 20), case when g%20=0 then 'draft' else 'active' end, case when g%20<>0 then now()-interval '30 days' end, array['Size'], '{}'::jsonb, array['festive']
from generate_series(1,600) g;
insert into products (tenant_id, handle, title, status, published_at, options, option_values)
select t.id, 'p-'||g, 'Product '||g, 'active', now()-interval '30 days', array['Size'], '{}'::jsonb from tenants t, generate_series(1,30) g where t.slug like 'shop%';
insert into variants (tenant_id, product_id, option_values, sku, price, unit_cost, stock, position)
select p.tenant_id, p.id, array[(array['S','M','L','XL','XXL'])[v]], p.handle||'-'||v, 99900, 40000, (random()*20)::int, v
from products p, generate_series(1,5) v where p.tenant_id='aaaaaaaa-0000-0000-0000-000000000001';
insert into variants (tenant_id, product_id, option_values, sku, price, unit_cost, stock, position)
select p.tenant_id, p.id, array[(array['S','M','L'])[v]], p.handle||'-'||v, 99900, 40000, 10, v
from products p, generate_series(1,3) v where p.tenant_id<>'aaaaaaaa-0000-0000-0000-000000000001';
insert into product_images (tenant_id, product_id, base, widths, width, height, position)
select p.tenant_id, p.id, 'https://x.public.blob.vercel-storage.com/tenants/'||p.tenant_id||'/p/'||p.id||'-'||i, array[320,640,1080], 1080, 1350, i
from products p, generate_series(1, 5) i where p.tenant_id='aaaaaaaa-0000-0000-0000-000000000001' or i<=2;
insert into collections (tenant_id, handle, title, kind) select 'aaaaaaaa-0000-0000-0000-000000000001', 'c'||g, 'Collection '||g, 'manual' from generate_series(1,20) g;
insert into collection_products (tenant_id, collection_id, product_id, position)
select c.tenant_id, c.id, p.id, row_number() over (partition by c.id order by p.handle) from collections c join products p on p.tenant_id=c.tenant_id and (hashtext(p.handle||c.handle) % 4 = 0);
-- A's order lines point at its variants (best-sellers, owed, held have something to read)
update order_lines l set variant_id = v.id, product_id = v.product_id from (select id, product_id, row_number() over () rn from variants where tenant_id='aaaaaaaa-0000-0000-0000-000000000001') v, orders o
 where o.id = l.order_id and l.tenant_id='aaaaaaaa-0000-0000-0000-000000000001' and v.rn = 1 + (o.number % 3000);
insert into order_lines (tenant_id, order_id, title, qty, unit_price, taxable_value, unit_cost, stock_taken_at)
select tenant_id, id, 'Thing', 1, subtotal, subtotal, 40000, placed_at from orders where tenant_id::text like 'cccccccc%';
-- customers: one per phone of A (150k), every order linked
insert into shop_customers (tenant_id, phone, name, source, created_at)
select 'aaaaaaaa-0000-0000-0000-000000000001', p, 'Shopper', 'checkout', now()-interval '100 days' from (select distinct phone p from orders where tenant_id='aaaaaaaa-0000-0000-0000-000000000001') x;
update orders o set customer_id = c.id from shop_customers c where c.tenant_id=o.tenant_id and c.phone=o.phone and o.tenant_id='aaaaaaaa-0000-0000-0000-000000000001';
-- order events: 3 per A order (450k)
insert into order_events (tenant_id, order_id, kind, actor_kind, at) select tenant_id, id, k, 'system', placed_at from orders, unnest(array['confirmed','packed','shipped']) k where tenant_id='aaaaaaaa-0000-0000-0000-000000000001';
-- outbox: 300k sent across shops, 3k due now
insert into outbox (tenant_id, kind, dedupe_key, payload, sent_at, created_at)
select (select id from tenants order by id offset (g % 500) limit 1), 'wa.order_update', 'k'||g, '{}'::jsonb, now()-interval '1 day', now()-interval '1 day' from generate_series(1,300000) g;
insert into outbox (tenant_id, kind, dedupe_key, payload, created_at)
select (select id from tenants order by id offset (g % 500) limit 1), 'wa.order_update', 'due'||g, '{}'::jsonb, now()-interval '5 minutes' from generate_series(1,3000) g;
-- webhook events: 200k processed, 500 waiting
insert into webhook_events (provider, event_key, tenant_id, payload, received_at, processed_at)
select 'razorpay', 'evt'||g, 'aaaaaaaa-0000-0000-0000-000000000001', '{}'::jsonb, now()-interval '2 days', case when g>500 then now()-interval '2 days' end from generate_series(1,200000) g;
-- @returns (after the baseline above): what Analytics' restocked and credit reads find in a shop with returns
-- came back: every A order received back gets its came-back event; two in three put the stock back (markCameBack)
insert into order_events (tenant_id, order_id, kind, actor_kind, reason, at)
select tenant_id, id, 'rto', 'system', case when number % 3 <> 0 then 'restocked' end, rto_delivered_at from orders
 where tenant_id='aaaaaaaa-0000-0000-0000-000000000001' and rto_delivered_at is not null;
-- credit notes after delivery on A: a return on 3% of delivered orders (half its piece restocked), a discount on 1%,
-- goodwill on 0.5%; and the reversal of every invoiced order that came back (not counted by the three reads)
create temp table cn_src as
select o.tenant_id, o.id order_id, o.invoice_number inv, o.delivered_at, o.rto_delivered_at, o.number, o.merchandise_net,
  case when o.rto_delivered_at is not null then 'reversal' when o.number % 100 < 3 then 'return' when o.number % 100 < 4 then 'discount' when o.number % 200 = 9 then 'goodwill' end kind
  from orders o where o.tenant_id='aaaaaaaa-0000-0000-0000-000000000001' and o.invoice_number is not null and (o.delivered_at is not null or o.rto_delivered_at is not null);
delete from cn_src where kind is null;
insert into credit_notes (tenant_id, order_id, number, against_invoice, reason, taxable, cgst, sgst, igst, total, issued_at, issued_by, kind)
select tenant_id, order_id, 'CN'||number, inv,
  case kind when 'reversal' then 'came_back' when 'return' then 'returned' when 'discount' then 'discount' else 'goodwill' end,
  t, case when kind = 'goodwill' then 0 else t*25/1000 end, case when kind = 'goodwill' then 0 else t*25/1000 end, 0,
  t + 2*(case when kind = 'goodwill' then 0 else t*25/1000 end),
  coalesce(rto_delivered_at, delivered_at + interval '4 days'), gen_random_uuid(), kind
from (select *, case when kind in ('reversal','return') then merchandise_net when kind = 'discount' then merchandise_net/10 else 5000 end t from cn_src) x;
insert into credit_note_lines (tenant_id, credit_note_id, order_line_id, qty, taxable, gst, gst_bps, restocked_qty)
select cn.tenant_id, cn.id, l.id, 1, cn.taxable, cn.cgst + cn.sgst, 500, case when cn.kind = 'return' and l.qty > 0 and (cn.number like '%0' or cn.number like '%2' or cn.number like '%4' or cn.number like '%6' or cn.number like '%8') then 1 else 0 end
  from credit_notes cn join order_lines l on l.tenant_id = cn.tenant_id and l.order_id = cn.order_id
 where cn.tenant_id='aaaaaaaa-0000-0000-0000-000000000001' and cn.kind in ('reversal','return');
vacuum analyze;
