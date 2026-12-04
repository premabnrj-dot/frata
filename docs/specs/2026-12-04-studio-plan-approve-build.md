# Studio: plan, approve, build
Status: active · Date: 2026-12-04 · Mockup: https://claude.ai/artifact/A7c9RxABjMY5B8HiAnn82i (`docs/mockups/2026-12-04-studio-plan-approve.html`) · Approved: owner, 2026-12-04 (calls 1 and 3–10 as recommended, call 2 rejected: credits stay on the plan card; scope approved the same day, "studio plan is approved, finish that up")

Plan: `docs/plans/2026-12-04-studio-plan-approve-build.md`.

## Goal
Ranked problem 5 (a premium storefront, built as code by partners or the agent). Today the agent writes code on any
message and a partner learns what changed only from the preview. Plan first, approve, then build: nothing is spent or
built before a Lead or the firm's owner says yes, and two people never build over each other.
Measure: on the test store, every build has an approved plan (0 builds without one); 0 builds refused as out of plan
after the agent change settles; Out of date and busy refusals counted, not merged.

## Job
A partner's Lead or owner asks Studio for a change, reads what it will touch (its parts and their reach on five page
thumbnails), approves it once, and watches one card grow from Plan to Preview vN, with an honest time and a safe failure.

## Research
In the mockup (§ What changed, the three reviews of 2026-12-04). Taken: a plan card that grows (Linear's issue card
moving through states), a reach shown before approval instead of a second confirm (Shopify's theme editor marks which
templates a section reaches), a page picker that opens on the current page with search capped at 20 (Shopify's
"Change template" menu), time shown as elapsed until history exists (Vercel's build log).

## Design
Every screen and state is the mockup's: State, Failures, Pages, at 1280 and 390. The pilot is the mockup's Pilot cut:
the plan card and Approve; Writing, Queued, Building, Checking, Ready; the Console line; the page thumbnails; the
searchable page picker; the scope words Whole website, All product pages, All collections, Home page only. After it:
layouts with Keep or Apply, Restore, Console's versions list, time left from this website's history.

## Design review (frata-planning § 3; the three reviews of 2026-12-04 are the stress test, folded into the plan)
- **UI/UX:** one card, one primary (Approve and build), Choose parts beside it; every state drawn, eight failures each
  "Nothing changed · vN is still on screen" with one way on. Builders read-only ("Waiting for a Lead").
- **Tenancy:** two new store tables (`studio_plans`, `studio_plan_items`) with grant, RLS, `tenant_rows`, `partner_only`,
  Builder rows, proof § 117. The picked page is checked against the bound store at Send and stored on the turn, never a
  tool input. New capability `studio.build` (partner people only; the database lock is `app_site_builder_bind`).
- **Modularity:** pure `src/domains/studio/plan.ts` and `src/domains/sites/parts.ts`; reads in `src/lib/queries/`;
  actions in Studio's `actions.ts`; definers for every write.
- **SSOT / DRY:** a plan's state, its step, its time and its scope are derived (timestamps, part → scope, path → part);
  a version's number stays `row_number`; the shown preview stays "newest ready, not discarded".
- **YAGNI:** no layouts, Restore, Console versions list, history-based time or "Usually N" credits in the pilot.
- **KISS:** one plan row per proposal, items as rows, approval and the build turn opened in one transaction.
- **Scalability:** one plan in flight a store, checked under the site's row lock; plans grow with turns (tens a day).
- **Performance:** the picker is a keyset read of 21 rows, no counts, `private, no-store`, 250 ms debounce, a per-person
  limit; thumbnails are inline SVG; the card's lazy parts stay inside Studio's 133.4 kB pin.
- **Reliability:** a build on the host can't be cancelled (no Vercel token): Stop only in Writing and Queued.
- **Security:** every action is `requireStudio`, the store pin, `studio.build`, then a definer that re-checks the bind;
  a removed person's unpushed builds are cancelled; the sender re-checks the person before a push.
- **Motion and visuals:** the existing steps and pulse; thumbnails as pictures of reach; no outlines on the preview.
- **Unit economics:** a change is two turns (plan, build); a build turn holds the full 40 credits or doesn't start.
- **Storefront API:** unchanged.
- **Blast radius:** `send`, `preview_build`, the `site.build` sender, `app_site_request`, `app_site_push_result`,
  Studio's screen and its four flows.

## Out of scope
Layouts with Keep or Apply (the first store with a product page of its own design); Restore and Console's versions list
(publishing, V2a phase 2–3); time left and "Usually N" from history (3 or more builds on a site); a Frrata preview
domain for the `…vercel.app` address (V2a 1b); the Storefront API's 600 cap and `coreCatalogue` reading every
`collection_products` row (a store-scale follow-up).

## Facts used
Managed Agents' custom tools and agent versions: `frata-integrations` § Anthropic (the agent file and
`agentMatches` already rely on them; no new third-party fact).
