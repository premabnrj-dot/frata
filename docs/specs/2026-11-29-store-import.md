# Bring your store (Shopify and WooCommerce)
Status: built (SI·1, 2026-11-29) · Date: 2026-11-29 · Mockup: https://claude.ai/artifact/Pykb3hFhoeNMJBvrRjwszz (`docs/mockups/2026-11-29-store-import.html`) · Approved: owner, 2026-11-29 (the five recommended calls)

## Owner's calls after the reviews (2026-11-29)
| Question | Decision |
|---|---|
| Import customers in SI·1? | **Plan a Customers module first.** Customers import waits for it; SI·1 brings products, photos and past orders |
| What counts as "came back" | Only a past COD order whose export shows a refused or returned parcel, proven against a real dated Shopify export; otherwise an earlier order only |
| Who imports customers and past orders | Owner, admin, a partner before handover (new capability `shop.import`); never staff, a handed-over partner or a support visit. Products stay any member |
| Photo links | **Fetched in SI·1**: outbox, `fetchWithTimeout`, https only, size and type caps, no private hosts, sharp once, stored like uploads; a dead link leaves "Needs photos" |

## Review findings folded in (architecture, tenancy, security, speed; 2026-11-29)
- Past orders are **one table, no lines**: `tenant_id`, `job_id`, `source`, order name, `phone`, `placed_at`, `cod`, `outcome`.
  Unique `(tenant_id, source, order_name)`, `on conflict do nothing`. No name, address, pincode, email or totals.
  Grant `select, insert, delete` to `frata_app` only; RLS and a `tenant_rows` policy; nothing for `frata_builder`, `frata_admin`
  or analytics. A gate keeps the module out of shop, Storefront API and preview code. Deleted after two years in the daily
  erase run through an ids-only definer; deleted with the shop.
- **One job module for every kind**: `import_jobs` gains `kind` and `run_id` (Undo deletes one run, re-read and locked);
  limits, the daily cap and every reader filter by kind; the lease and chunks move to a kind-free module with a writer per kind.
- `import_rows` for orders keys by order name, never a phone; errors never quote a cell; cells cleared at the end, on Undo,
  and by a daily sweep of jobs idle over 24 h. The page remembers file names, sizes, hashes and counts only, per shop and user,
  in session storage, cleared on sign-out and shop switch.
- Risk reads one lateral count behind `hasPhone` on index `(tenant_id, phone, placed_at) include (outcome)`, with
  `cameBackSql`'s meaning; the order page says which counts came from the old store. An order's risk can now change after an
  import: `risk.ts`'s comment says so.
- Per-kind allow-lists of columns (unmapped columns never leave the browser) and cell caps; formula escaping keeps the
  product importer's, and the phone reader strips a leading `'`. Phones read through `cleanMobile`.

## WooCommerce, checked 2026-11-29 (woocommerce.com, pages modified 2026-10 to 2026-11)
Products: the built-in CSV exporter. Customers: Analytics › Customers › Download (CSV with Billing phone; emailed when large).
Orders: the Orders report CSV has no phone, so WooCommerce past orders cannot feed risk from a file and wait for SI·3
(Connect with a read-only REST key). The WooCommerce Files view shows two files, not three (a Deviation the owner is told).

## DPDP (owner's call 2026-11-29: decide by the standard, no wait for the CA)
The shop stays the data fiduciary; Frrata is its processor (DPDP Act s.8(2): a fiduciary may engage a processor under a
contract). Moving a shop's own customers and their orders to a new processor for the same purpose (selling to and
delivering for them) needs no fresh consent. What is never carried: a marketing opt-in, which was given under the old
shop's notice; imported and checkout-created customers get no `customer_consents` row, and are asked at their next
checkout under Frrata's notice (unticked, s.6). Imported rows never enter a marketing audience. Data kept is the minimum
the purpose needs (phone, a name, past orders' outcomes), and past orders are deleted after two years.

## Speed review folded in (2026-11-29, measured at the 10× seed)
- Risk: one `left join lateral` in `riskFactsWith` on index `(tenant_id, phone, placed_at) include (came_back)`: +0.5 ms per
  Orders page (2.0 ms today); never a pre-aggregate or a stored count. Plus `(tenant_id, job_id)` for Undo.
- Limits per kind: orders about 40k rows and 25 MB; customers 15 MB. Chunks of 500 orders (about 200 kB), capped by bytes
  and records so a statement stays far under 65,535 parameters.
- Past orders skip the lease's re-read of earlier chunks; `import_rows` holds only rows to fix, never cells.
- Browser parse: papaparse `chunkSize` 1 MB with a yield between chunks, rows built in `step`, only mapped columns kept.
- First load: Start and Files in the page, the rest through `import()`; target about 142 kB.
- Past-order chunks revalidate the import page only; the order page's risk read moves into its main transaction.

## Goal
North star (3) catalogue operations and (1) COD/RTO losses. A brand moving from Shopify or WooCommerce brings three files
(products, customers, orders); today only products have a door, under Products. Measure: share of new shops from those
platforms that finish an import within 7 days of sign-up, and COD orders in a moved shop's first month whose phone has
history (a risk reason that would otherwise be blank).

## Job
An owner leaving Shopify or WooCommerce drops her export files on one page, sees what will arrive and what won't, and
imports it all in one run, on a computer or a phone, without touching anything already in her shop.

## Research (2026-11-29; integration-researcher; Shopify help pages carry no date, so every Shopify fact is [U])
| Source | Taken |
|---|---|
| Shopify migration guide (help.shopify.com, undated [U]) | Products, then customers, then historical orders, in that order |
| Shopify exports (help pages, undated [U]) | Customer and order CSVs are emailed above 50 rows; customer CSV ≤ 15 MB; an order's extra lines sit on extra rows; Financial and Fulfillment Status columns; product CSV carries no collections |
| Shopify API (shopify.dev, changelog 2025-10-30 and undated pages [U]) | Admin-made custom apps can't be created from 2026-01-01; a store outside Frrata's organisation needs an app it installs (authorization code grant, custom distribution, an IP allowlist from 2026-11-20); orders older than 60 days need `read_all_orders`. So: files first |
| WooCommerce (search snippets only [S]; its hosts did not resolve) | Core exports products; customers and orders need the paid export extension. To recheck before WooCommerce customers and orders are built |
| Zoho Commerce ([S]) | Products and customers, duplicates skipped by default. Skip: leaving orders behind |
| Frrata product import (built, `docs/specs/2026-11-11-product-import.md`) | Browser parse, dry run, drafts, rows to fix, a lease that resumes: reused for every kind |

## Design (mockup views Start, Files, Check, Importing, Done; WooCommerce; a file we don't know; nothing left)
1. **Start.** Shopify or WooCommerce. "A spreadsheet instead" goes to Import products.
2. **Files.** One drop zone for every file at once. Each file is recognised by its headers (the product importer's
   `sourceOf` extended to customer and order headers) and becomes a ticked row with its count. Beside it, the three
   exports to make, each with an "Open Shopify" link and an Emailed tag. A file we can't tell is asked "It is…".
   Nothing is sent. The page remembers which files were added, so a merchant waiting for an email comes back to it.
3. **Check.** Three tiles (products, customers, past orders), each with its counts and a tick to leave a kind out.
   One list of rows to fix across files, with Download. Primary "Import everything"; safe "Keep my shop as it is".
4. **Importing.** A bar per kind, in order; the page can close (the product importer's lease and chunks).
5. **Done.** What needs her next, each with its button: photos, GST rates, publish drafts, rows to fix. "Undo this
   import" deletes this run's drafts, customers it created and its past orders.

**Rules** (pure, in `src/domains/` beside the product import):
- Customers by phone: an Indian mobile (`shop_customers_phone`), normalised from +91, 0 and spaces; without one, a row to
  fix. A phone already in the shop is kept as it is (nothing overwritten). No marketing consent is carried (call 3).
- Past orders: grouped by order name (one row per line); last two years only; paid, refunded, cancelled and returned
  read from Financial and Fulfillment Status; a returned or refused COD parcel counts as "came back". Stored as history
  in their own table, never in `orders` (call 2): no fee, GST, stock, profit, message or Orders list.
- COD risk (`src/domains/orders/risk.ts`) reads `earlierOrders` and `cameBack` from orders and past orders by phone.
- Products: unchanged importer; Shopify handles kept so old product addresses stay the same.

## Design review
- **UI/UX:** one primary per step; counts before detail; nothing written before Check; every kind can be left out; Undo
  for one run. States: empty drop zone, a file we can't read, a file we can't tell, one file, all files, nothing left to
  import, no permission (owner and admin; a partner before handover), phone. Recognition over recall: the exports to
  make are listed, ticked as each file arrives.
- **Tenancy:** new tables `past_orders` and `past_order_lines` (or one table with lines as rows: decided in the plan),
  tenant-scoped, grant, RLS and policy in one migration; written by the member's own connection; tenant from
  `requireMember`, never the file. `import_jobs.source` and a `kind` column extend the existing job.
- **Modularity:** parse and group in `src/domains/catalogue/import/` (products) and a new `src/domains/import/`
  (customers, past orders); writes in `src/lib/import/`; actions under `console/import/`.
- **SSOT / DRY:** a customer is one `shop_customers` row; a past order is never copied into `orders`; risk counts are
  derived at read time from both tables, never stored.
- **YAGNI:** no Connect (phase 3), no old-link redirects (phase 2), no discount codes, gift cards, reviews, blogs, passwords.
- **KISS:** the product importer's flow, with two more file kinds and one history table.
- **Scalability:** 2 years of orders for a 500-orders-a-month shop is 12k orders, about 30k lines; chunks of 500; one
  index on `(tenant_id, phone)` for the risk read.
- **Performance:** risk's query gains one indexed count per order on the Orders list; EXPLAIN at a 10x seed in the plan.
- **Reliability:** no outbound call; a stopped run resumes from its lease; the same file twice is a no-op (its hash).
- **Security:** files parsed in the browser; cells length-capped; formula cells as text; phones and names are PII:
  past orders keep name, phone, pincode, totals and dates only (no street address, no email), and are erased with the
  shop's erasure rules.
- **Motion and visuals:** the step strip, the ticked tray, a bar per kind.
- **Unit economics:** none: past orders carry no fee (`unit-economics-reviewer` to confirm on the plan).
- **Storefront API:** no change.
- **Blast radius:** the product importer (shared), `risk.ts` and its query, the customer page.
- **Stress test:** in the plan, against the product importer's actions and the risk query.

## Phases
| Phase | What |
|---|---|
| SI·1 | Bring your store: Shopify and WooCommerce products, customers, past orders; risk reads them |
| SI·2 | Old links: Shopify URL redirects file and WooCommerce `/product/` addresses kept working |
| SI·3 | Connect the old store instead of files (signal: a third of moves stall waiting for emails) |

## Out of scope
Discount codes and gift cards (signal: two shops ask), reviews (a review import of its own), blog posts and pages
(websites are code, ADR-0014), passwords (no platform exports them).

## Facts used
See Research. To recheck before building WooCommerce customers and orders: the core exporter and the export extension
(woocommerce.com pages unreachable on 2026-11-29). For the owner's CA: whether imported customers need a fresh notice,
and whether an old marketing opt-in may be reused (DPDP s.5–6; the Rules' main obligations from 13 May 2027 [S]).
