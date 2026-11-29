# Bring your store — build plan

**Mockup:** https://claude.ai/artifact/Pykb3hFhoeNMJBvrRjwszz
**Approved:** owner, 2026-11-29 (five calls; after the reviews: customers after the Customers module, came back only with evidence, no support visits, photo links in SI·1)
**Review:** architecture-reviewer 18 findings folded into the spec, 2026-11-29
**Review:** tenancy-auditor 8 findings folded into the spec and tasks 1, 3, 5, 2026-11-29
**Review:** security-reviewer 12 findings folded into the spec and tasks 2, 3, 5, 6, 2026-11-29
**Review:** speed-reviewer 9 findings folded into the spec and tasks 1, 4, 7, 2026-11-29

Unit economics: not run, past orders carry no fee and nothing a merchant pays changes (spec § Design review).

Status: done (SI·1 released 2026-11-29; SI·2, SI·3 not started) · Spec: `docs/specs/2026-11-29-store-import.md` · Phase SI·1 · Starts after Customers CM·1 ships (`docs/plans/2026-11-29-customers.md`)

Goal and design are in the spec. Order: the kind-free job first, then past orders and risk, then customers and photos, then the page.

## Regression net (before task 1)
`npm run e2e -- --only import,orders,neel-order` green; `npx vitest run src/domains/catalogue/import src/domains/orders`; `npm run verify:tenancy`.

## Tasks
| # | Task | Verify |
|---|---|---|
| 1 | **One job for every kind.** Move `sheet`, `cells`, `fix-file`, `sourceOf` to `src/domains/import/` (catalogue keeps the product rules); the lease and chunks to `src/lib/import/jobs.ts` with a writer per kind. Migration: `import_jobs.kind` (CHECK) and `run_id` (composite self-FK), the file-hash key per kind, per-kind `planned` caps; `import_rows` key by row number or order name, cells only for rows to fix. Limits per kind (orders about 40k rows and 25 MB, customers 15 MB); the daily cap counts runs; every reader (`importPage`, history) filters by kind | `npx vitest run src/domains/import src/domains/catalogue/import`; `npm run verify:tenancy`; `npm run e2e -- --only import` still green |
| 2 | **Who may.** `CAPABILITIES` gains `shop.import` (owner, admin, partner) with the owner's line; a partner is refused once the shop has an owner (`hasOwnerHeldIn`), a support visit is refused for customers and past orders; every chunk and Undo re-reads the job's kind and re-checks | `npm run check:capabilities`; `npm run check:actions`; tests per refusal |
| 3 | **Past orders.** `past_orders` (one table: `tenant_id`, `job_id`, `source`, order name, `phone`, `placed_at`, `cod`, `outcome`), unique `(tenant_id, source, order_name)`, indexes `(tenant_id, phone, placed_at) include (outcome)` and `(tenant_id, job_id)`; grant select, insert, delete to `frata_app` only, RLS, `tenant_rows`. A pure classifier reads Shopify and WooCommerce statuses into an outcome; "came back" only with a refused or returned COD parcel, proven against a real dated Shopify export kept as a fixture (`integration-researcher` dates it). Two years only. Daily erase of rows older than two years through an ids-only definer. A gate keeps the module out of `src/app/s/**`, the Storefront API, modules' API files and the preview | `npx vitest run src/domains/import`; `npm run verify:tenancy` (new §: A/B, FKs, exact grants, Undo scope); `npm run check:tenant` |
| 4 | **Risk reads them.** One `left join lateral` in `riskFactsWith` adds past earlier orders and came back by phone, with `cameBackSql`'s meaning; the order page says which counts came from the old store and reads risk inside its main transaction; `risk.ts`'s comment says a risk can change after an import | `npx vitest run src/domains/orders`; EXPLAIN as `frata_app` at the 10× seed (Orders page and Home's to-confirm scope under budget); `npm run e2e -- --only orders` |
| 5 | **Customers** (needs CM·1). Writer: `on conflict (tenant_id, phone) do nothing returning id`, `source = 'import'` (CHECK), `import_job_id`; never a consent row; marketing columns dropped in the browser; imported rows kept out of EkCode's counts and any audience (a test pins it); Undo deletes only rows of that run with no `pairwise`, session, consent or order (restrictive delete policy) and reports the rest as kept; the Customers quick look adds the phone's past orders |  `npm run verify:tenancy` (the delete policy refuses each kept case); `*.int.test.ts` |
| 6 | **Photo links.** Product photo URLs enqueue one outbox job per product; the worker fetches with `fetchWithTimeout`, https only, no private or link-local hosts (resolved address checked), size and content-type caps, sharp once, stored like uploads; a dead link leaves "Needs photos" | `npx vitest run src/lib/media`; an SSRF test per refused host; `npm run e2e -- --only import` |
| 7 | **The page.** Console `import/` with Start, Files, Check, Importing, Done, WooCommerce, a file we can't tell, nothing left; files recognised by headers; papaparse `chunkSize` 1 MB with a yield, rows built in `step`, mapped columns only; session storage keeps names, sizes, hashes and counts per shop and user, cleared on sign-out and shop switch; Start and Files in the page, the rest by `import()`; entries on Home's setup list and in Settings | `npm run e2e -- --only store-import,import,ux`; first load ≤ 142 kB; `mockup-parity-reviewer`, `design-system-reviewer`, `words-reviewer` |
| 8 | **Undo one run**: one transaction scoped by tenant and `run_id`, the run re-read and locked; drafts, past orders and untouched customers go; the counts kept are shown | `*.int.test.ts`; e2e step |
| 9 | Release: merge `main`, renumber migrations, `release:check`, `verify:tenancy`, production SQL printed and applied with its drizzle row, push on the owner's word, runtime errors after an hour and the next day; skills updated with version bumps | `release-agent`; `npm run check:skills` |

Each task ends with `npm test`, `npm run typecheck` and `impact-reviewer` on its diff.

## Practices recorded in skills
- `frata-architecture`: one import job for every kind; past orders as history outside `orders`; the gate keeping them off shopper surfaces.
- `frata-design-language`: the multi-file tray (a ticked row per recognised file, the exports to make beside it).
- `frata-integrations`: the dated Shopify export facts and the WooCommerce recheck.

## Repetitive work → agents and scripts
| Chore | Becomes |
|---|---|
| Keeping past orders off shopper code | a `check:tenant` rule (task 3) |

## Deviations
| Mockup element | Built | Reason | Owner seen |
|---|---|---|---|
| Entry points (Home's setup list, Settings) not drawn | Both link to the page | The spec names them; the mockup shows the page only | Told in the plan, 2026-11-29 |
| WooCommerce Files drew three files (customers and orders through the export extension), and its Start card "Products, customers, orders" | Two files: products, and customers from Analytics › Customers; past orders wait for Connect (SI·3) | WooCommerce's docs (2026-11-13): the Orders report CSV carries no phone | Mockup updated and told in the build report, 2026-11-29 |
| The page remembers files added earlier (emailed exports) | Files are chosen again; the checklist shows which exports to make | A File can't be kept across visits; names alone would only say "choose it again" | Told in the build report, 2026-11-29 |
| Mockup's "Photos for 12 products · links didn't open" | Photos arrive after the import; a draft whose links fail stays "Needs photos" in Products | The fetch runs after the import commits (outbox), so Done can't count failures yet | Told in the build report, 2026-11-29 |
| Mockup Done's GST and photo rows | One "Review and publish the drafts" row (Products shows what each draft needs) | Products' own readiness list already says it per draft | Told in the build report, 2026-11-29 |
| A step strip on every step | The page's steps change in place with no strip | Fewer things on screen; the buttons name the next step | Told in the build report, 2026-11-29 |
| The platform cards' round logo tiles (green S, purple W) | Cards with the platform's name only | Brand colours would be literals outside the design tokens (check:hex) | Told in the build report, 2026-11-29 |
| "Keep my shop as it is", "Already in your shop", "already in your shop" (Check and its empty state) | "store" in each | The glossary says store, never shop | Told in the build report, 2026-11-29 |
| Importing's "You can close this page" | "Keep this page open until it finishes" | The browser sends each part: closing pauses the import (a fact the mockup got wrong) | Told in the build report, 2026-11-29 |
| A step strip and per-step titles exactly as drawn | Each view has its own title, back link, meta and actions as drawn; no step strip | (above) | Told in the build report, 2026-11-29 |
| "Drop more files" with a "Choose files" button | The shared drop zone ("Drop more files or choose") | One drop zone across the console (Products › Import and Photos use it) | Told in the build report, 2026-11-29 |

## Built differently from the tasks (reasons)
- Task 1: the product importer is not moved into a kind-free module; customers and past orders have their own writer on the same job table
  (kind, run_id, one running job a shop, chunks in order). Lower risk to a shipped importer; nothing is computed twice.
- Task 3: "came back" is never inferred from a Shopify export (no column tells a refusal from a return); a real dated export must prove
  one before it is (owner's clear-evidence rule). Past orders still count as earlier orders in COD risk.
- Task 7: the browser parse is papaparse's step reading (as Products › Import), up to 25 MB and 60,000 rows for an order export; the
  1 MB chunked parse with yields waits for a phone test that needs it.

