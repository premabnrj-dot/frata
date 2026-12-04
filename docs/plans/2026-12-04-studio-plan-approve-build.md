# Studio: plan, approve, build (pilot cut)
Status: draft · Date: 2026-12-04 · Branch `claude/wizardly-tesla-3sv2gw` · Spec `docs/specs/2026-12-04-studio-plan-approve-build.md`
**Mockup:** https://claude.ai/artifact/A7c9RxABjMY5B8HiAnn82i (`docs/mockups/2026-12-04-studio-plan-approve.html`)
**Approved:** owner, 2026-12-04 (mockup: calls 1 and 3–10 as recommended, call 2 rejected, credits stay on the card; scope: "studio plan is approved, finish that up")
**Review:** architecture-reviewer pending
**Review:** tenancy-auditor pending
**Review:** speed-reviewer pending
**Review:** security-reviewer pending
**Review:** unit-economics-reviewer pending

Moves ranked problem 5. The agent plans first; a Lead or the partner firm's owner approves; the server starts the build
turn with the approved items; one card grows from Plan to Preview vN. Builds on V2a phases 0–1
(`docs/plans/2026-11-24-v2a-builds-and-previews.md`), the released Studio screen (`docs/plans/2026-12-02-studio-screen.md`)
and fd27b15d (a new chat continues from the site's newest good commit). The three reviews of the mockup (architecture,
tenancy, speed, 2026-12-04) are folded in below; each fix names its task.

## What the pilot builds (the mockup's Pilot cut)
- The plan card and Approve and build, Choose parts, Discard plan, Discard vN, Stop build, Build again, Plan again.
- The five steps Writing, Queued, Building, Checking, Ready, and the eight failures as drawn (Stopped, Build failed,
  Files refused, Checks to fix, Not enough credits, Credits ran out, Budget paused, Unavailable).
- The page thumbnails (inline SVG), the Console line, the searchable page picker (it replaces the page tabs).
- Scope words, a closed list: **Whole website**, **All product pages**, **All collections**, **Home page only**, plus
  Console-only lines (no build): "Prices are set in Console" (Open Products) and "Dates set in Console" (Open Content).
  These two are the only strict refusals (architecture review).
- One plan in flight a store; Out of date; a teammate building; a Builder's "Waiting for a Lead".
- No website yet: "Your first plan builds v1."

## Timing in the pilot
Phases come from `site_deployments` timestamps (speed review): Writing is the build turn (its `sent_at` to the
deployment's `created_at`); Queued `created_at` to `building_at`; Building `building_at` to `ready_at`; Checking
`ready_at` to `checked_at`. The card shows the time so far in every running phase. Time left from this website's last
5 builds is after the pilot (the cut table), so Building says "v8 stays on screen" and no minutes left; slow is a fixed
3 min of Building ("never under 3 min"; 2× the median comes with the history). Stop only in Writing and Queued.

## Out of scope here (listed, not built)
- The `…vercel.app` preview address needs a Frrata preview domain (V2a 1b, `frratapreview.online`).
- The Storefront API's 600 cap (`CATALOGUE_CAP`) and `coreCatalogue` reading every `collection_products` row: a
  store-scale follow-up of its own (speed review).
- No outlines on the preview (removed in the stress test).

## Phase 0 · The regression net (before any change, rule 5)

**0·1 Pin today's flows.** Run flows 96-studio, 99-studio-agent, 99-studio-pentest and 106-site-preview on the branch
and keep their shots as the baseline; record the Studio page's first load (pin 133.4 kB).
Files: none changed. Tests: the four flows. Verify: `npm run e2e -- --only studio,studio-agent,studio-pentest,site-preview`
and `npm run build`. Reviewer: impact-reviewer (baseline noted in this plan's As built).

**0·2 Unit tests for the rules this plan changes.** Pin as they stand: `progressOf` and `askedBuild`
(`src/domains/studio/steps.ts`), `stopReason`, `previewCardOf` (`src/domains/sites/preview.ts`), `planPush`
(`src/domains/sites/policy.ts`), `PREVIEW_ANSWERS` routing in `src/lib/studio/tools/preview-build.ts` (`answerFor`), and
`LATEST_COMMIT` through `siteMountWith`. Add only what is missing.
Files: `src/domains/studio/__tests__/screen.test.ts`, `src/domains/sites/__tests__/preview.test.ts`,
`src/lib/studio/__tests__/tools.test.ts`, `src/lib/studio/__tests__/mount.int.test.ts`.
Tests: those. Verify: `npx vitest run src/domains/studio src/domains/sites src/lib/studio`. Reviewer: impact-reviewer.

**0·3 Int tests for the definers this plan replaces.** `app_site_request` (busy, stale, canceled, daily cap, Builder
refused) and `app_site_push_result` (pushed, already, conflict, canceled, wrong team) on a real Postgres, so v2 can be
held to the same answers.
Files: `src/lib/db/__tests__/site-request.int.test.ts` (new). Tests: it. Verify: `npx vitest run src/lib/db/__tests__/site-request.int.test.ts`
against the throwaway Postgres (`frata-verify`). Reviewer: impact-reviewer.

## Phase 1 · Internal names out of partner-visible words

**1·1 Words.** `PREVIEW_WORDS.stop.why.vercel` becomes `why.build`: "We couldn’t build this version. Your last preview
is still up." (`src/domains/studio/preview-words.ts:38`; `stopReason` reads the new key). `STUDIO_WORDS.noCode.line`
becomes "Code shows here after the first preview." (`src/domains/studio/words.ts:28`). A test fails any partner-visible
Studio string naming a supplier or our machinery (Vercel, GitHub, git, branch, commit, repository, deploy, session,
Anthropic, Starter 0, tar, archive), over `preview-words.ts`, `words.ts` and the quoted person-facing parts of
`PREVIEW_ANSWERS`.
Files: those two, `src/domains/sites/preview.ts`, `src/domains/studio/__tests__/words.test.ts`.
Tests: words.test, preview.test. Verify: `npx vitest run src/domains/studio src/domains/sites && npm run check:words`.
Reviewer: words-reviewer, impact-reviewer.

The agent's banned words land with phase 4 (one agent version for both).

## Phase 2 · Data and access

**2·1 Engines first (pure, tested).**
- `src/domains/studio/plan.ts`: `PLAN_PARTS` (header, bar, footer, style "Colours and fonts", home, all "Shop all page",
  collection, product, bag; plus `console.products`, `console.content`), `SCOPES` (the four words), `scopeOf(part)`
  (derived, never stored); `PlanInput` (zod, closed: a title ≤ 80, 0–5 build items `{ part, scope, what ≤ 120 }`, 0–2
  console lines; a scope that is not `scopeOf(part)` is refused; at least one item or one console line); `planState(rows,
  now)` from timestamps: proposed, out_of_date, not_built (expired), discarded, writing, queued, building, checking,
  ready, and the failures stopped, failed, refused, checks, ran_out, down; `inFlight(state)`; `timing(rows, now)` (the
  phase, seconds so far, `slow` at 180 s of Building); the reach of a plan on the five page thumbnails
  (`reach(items)`); the words of every state (`PLAN_WORDS`, the mockup's exact strings).
- `src/domains/sites/parts.ts`: `partOfPath(path)` for every path `planPush` allows (the starter's files named one by
  one, old and new layout: `components/landing.tsx` home, `components/card.tsx` whole website, `components/bag-view.tsx`
  bag, `app/products/**` product, `app/collections/**` collection, `components/shared/**`, `app/layout.tsx`, `lib/**`,
  styles and fonts whole website; `public/**` belongs to any plan); `planAllows(parts, changed)` answers the first path
  outside the approved parts.
Files: those two and their `__tests__` (a test walks `kit/starter` and fails any file `partOfPath` can't place);
`src/domains/studio/__tests__/sql-drift.test.ts` pins `inFlight` against the SQL predicate of 2·3.
Tests: `plan.test.ts`, `parts.test.ts`. Verify: `npx vitest run src/domains/studio src/domains/sites`.
Reviewer: architecture-reviewer, impact-reviewer.

> Numbers moved (2026-12-04): 0212 went to the stuck-"Building" fix (V2a 1·8b, `drizzle/0212_sites_vercel_dispatch.sql`), which ships first; this plan's migrations are 0213–0215.

**2·2 Schema (`drizzle/0213_studio_plans.sql`, `npm run db:generate`).**
- `studio_plans`: `id`, `tenant_id`, `partner_id`, `session_id`, `tool_call_id` (unique), `made_by` (user), `title`,
  `site_id` and `base_deployment_id` (null for no website yet; composite FK to `site_deployments (tenant_id, site_id,
  id)`), `created_at`, `approved_at`, `approved_by`, `build_turn_id` (composite FK to `studio_turns`' scope),
  `discarded_at`, `discarded_by`, `expired_at`. CHECKs: approved pair, discarded pair, at most one of discarded and
  expired, expired only before approval, title ≤ 80. Unique `(tenant_id, partner_id, id)` and `(tenant_id, id)`.
  Indexes: `(tenant_id, created_at desc)`, `(session_id, created_at)`, `(build_turn_id)`.
- `studio_plan_items`: `plan_id`, `tenant_id`, `partner_id`, `n` (1–7), `part` (CHECK from `PLAN_PARTS`), `what`
  (≤ 120), `left_out_at` (Choose parts, set at approval; null for console lines). PK `(plan_id, n)`; composite FK to
  the plan's scope.
- `site_deployments`: `plan_id` (composite FK `(tenant_id, plan_id)`), `discarded_at`, `discarded_by` (pair CHECK; only
  on a ready row).
- `studio_turns`: `page_kind` (home, all, collection, product, bag, faq, page; CHECK) and `page_id` (required exactly
  for collection, product and page).
- `studio_messages`: kind `plan` and `plan_id` (CHECK: `plan` ⇔ `plan_id`).
No jsonb holds state; a plan's state is its timestamps and its build's rows.
Files: `src/lib/db/schema-studio.ts`, `src/lib/db/schema-sites.ts`, the migration and `drizzle/meta/`.
Tests: typecheck. Verify: `npm run db:generate && npm run typecheck`. Reviewer: tenancy-auditor.

**2·3 Access (`drizzle/0214_studio_plans_access.sql`, `--custom`).** Every definer is security definer,
`set search_path = ''`, revoked from public, anon, authenticated, service_role, frata_admin, frata_builder and every
login but its one caller's; the store from `app_current_tenant()`, the person from Studio's bind, never an argument.
- Both tables: `grant select … to frata_app` only (every write is a definer), `tenant_rows`, restrictive `partner_only`
  (as 0167), RLS on, nothing to anon or authenticated, none to frata_admin; frata_builder `builder_rows` and
  `builder_only` on the Builder's own sessions' plans (as 0187), named columns. frata_builder gains select on
  `site_deployments.plan_id, discarded_at`, and on the picker's `shop_pages` columns if it lacks them.
- `app_studio_plan_propose(tool_call, title, items)` (frata_app, the `plan_propose` executor in `asTurn`'s write): the
  plan, its items, its `plan` message, its base (the site's newest ready, not discarded deployment); the session's
  earlier unapproved plans expire.
- `app_studio_plans_expire(session)` (frata_app, a person's Send): the session's unapproved plans expire (owner call 3:
  no clock; the old card turns grey, Not built).
- `app_studio_plan_approve(plan, shown, left_out, turn)` (frata_app, inside the transaction that opens the build turn):
  `app_site_builder_bind` (a Builder is `not_allowed`); the plan is this store's and bound partner's, proposed, or ended
  unbuilt (Build again); `late` when a newer ready version than its base exists; `moved` when `shown` is not that base
  (the preview on the person's screen moved); `busy` while another plan is in flight (the site's row, or the tenant's
  when there is no site, held FOR UPDATE, then `app_studio_plan_in_flight()`); not every item left out; sets
  `approved_at`/`approved_by` (first approval), `left_out_at`, `build_turn_id`; one `audit_events` row
  (`studio.plan.approved`, target the plan, detail the parts' names only).
- `app_studio_plan_discard(plan)`: proposed, out of date or ended unbuilt; audited.
- `app_site_stop()` (tenancy review): the store's in-flight row only while `building_at is null` and only when its
  session is the caller's own (`busy` otherwise; `building` once started: no Vercel token, a build on the host can't be
  cancelled); sets `canceled_at`; audited. A canceled row's later delivery is `already_final` (0209), never shown.
- `app_site_discard(deployment)`: the row the person saw, the newest ready and not discarded, with nothing in flight;
  `moved` otherwise; audited. The shown preview and `LATEST_COMMIT` skip discarded rows.
- `app_studio_room()`: the credits this person may still use on this client now (the least of the partner's balance,
  the client's budget left and the person's day), and whether the budget is paused. Ids in, numbers out.
- `app_site_request_v2(session)` (expand, O1): as v1, and the open turn must be an approved plan's `build_turn_id`
  (`no_plan`), its base still the newest ready (`late`); writes `plan_id` on the row.
- `app_site_push_result_v2(outbox, sha, code)` (frata_studio_cron): as v1, and the deployment's session person must
  still pass `app_studio_person` (`actor`, the row failed `actor`) (tenancy review).
- Trigger `members_studio_gone` (after delete, or update of role, of a `partner` or `builder` row): that person's
  unpushed rows on that store are canceled and their unapproved plans expire. One trigger covers every remover
  (`app_partner_remove_member`, `app_partner_assign`, `app_partner_set_role`, `app_remove_partner`, `admin_end_partner`).
- `app_studio_plan_in_flight()`: the SQL mirror of `inFlight`, internal (no caller grant).
Files: the migration; `scripts/check-tenant.mjs` (§ 7b columns, § 7d logins), `scripts/check-studio.mjs` (each definer's
one caller file). Tests: `npm test`. Verify: `npm test`. Reviewer: tenancy-auditor, security-reviewer.

**2·4 Proof § 117.** `scripts/verify/tenancy.sql` rows: both tables per store and per partner (read and write refused
across stores and partners, and to frata_admin, anon, authenticated); a Builder reads only their own sessions' plans
and approves nothing; approve `late`, `moved`, `busy`; stop from another person's session `busy`, after `building_at`
`building`; discard `moved`; request_v2 `no_plan`; push_result_v2 `actor` after the person is unassigned; the trigger
cancels an unpushed row and leaves a pushed one; every new definer revoked from the roles above; `search_path` empty.
Files: `scripts/verify/tenancy.sql`. Tests: the proof. Verify: `npm run verify:tenancy`. Reviewer: tenancy-auditor.

**2·5 Capability `studio.build`.** `CAPABILITIES['studio.build'] = ['partner']` (the partner firm's owner, and a Lead
assigned to the store: `app_studio_person` already requires the assignment; never a Builder, never the store's own
people). `studio.use` keeps proposing. `StudioOk.canBuild` from `holds`; the definers stay the lock.
Files: `src/domains/tenancy/roles.ts`, `src/domains/tenancy/__tests__/capabilities.test.ts`, `src/lib/studio/with-studio.ts`.
Tests: capabilities.test, with-studio.test. Verify: `npx vitest run src/domains/tenancy src/lib/studio && npm run check:capabilities`.
Reviewer: tenancy-auditor.

## Phase 3 · The server

**3·1 Tools.** `plan_propose` (input `PlanInput`; runs `app_studio_plan_propose`; answers the plan's number of
changes and "Wait for the person to approve. Write no files."). `catalogue_find` (`{ q }`, 1–60 chars; up to 20
products and collections, as frata_builder through `ctx.reads`, the picker's SQL). `store_facts` adds totals
(`products.active`, `collections.count`) and `more: true` when it lists 20 of more (architecture review: no silent cap).
`TOOL_NAMES`, `TOOL_INPUTS`, `WORK_WORDS` ("Planned the change", "Found products"), the agent file's tool list.
Files: `src/domains/studio/tools.ts`, `src/domains/studio/words.ts`, `src/lib/studio/tools/plan-propose.ts`,
`src/lib/studio/tools/catalogue-find.ts`, `src/lib/studio/tools/index.ts`, `src/lib/queries/builder.ts`,
`studio/agents/frrata-agent/agent.md` (tools block only). Tests: `src/lib/studio/__tests__/tools.test.ts`,
`src/lib/studio/__tests__/plan-propose.int.test.ts`. Verify: `npx vitest run src/lib/studio && npm run check:studio`.
Reviewer: architecture-reviewer, security-reviewer.

**3·2 Builds need an approved plan.** `preview_build` calls `app_site_request_v2`; `no_plan` and `late` get
`PREVIEW_ANSWERS` lines. The `site.build` sender reads the plan's approved parts with the deployment
(`deploymentForBuild`), runs `planAllows` after `planPush`, and records `out_of_plan` through `app_site_push_result_v2`
("It touched more than the plan said"); an `actor` answer pushes nothing.
Files: `src/lib/studio/tools/preview-build.ts`, `src/domains/studio/tools.ts`, `src/lib/sites/build-sender.ts`,
`src/lib/queries/sites.ts`, `src/domains/sites/preview.ts` (`stopReason`). Tests: tools.test,
`src/lib/sites/__tests__/build-sender.test.ts`, site-request.int.test (v2 answers v1's plus the new ones).
Verify: `npx vitest run src/lib/sites src/lib/studio src/lib/db/__tests__/site-request.int.test.ts`. Reviewer: security-reviewer.

**3·3 Send carries the picked page.** `SendInput` gains `page: { kind, id? }`. At Send the server reads the product,
collection or page in the bound store (a miss is `input`), stores `page_kind`/`page_id` on the turn and puts one line
before the person's text to the agent ("This page: Product · <title> (/products/<handle>)"); the id is never a tool
input (tenancy review). A person's Send runs `app_studio_plans_expire`.
Files: `src/app/(partner)/partner/studio/actions.ts`, `src/lib/studio/sessions.ts`, `src/domains/studio/plan.ts`
(`pageLine`). Tests: `src/lib/studio/__tests__/actions.test.ts`, `sessions.int.test.ts` (a page of another store is
refused; the line is built on the server). Verify: `npx vitest run src/lib/studio`. Reviewer: tenancy-auditor.

**3·4 Actions.** In `actions.ts`, each `requireStudio`, `canBuild`, the `store` pin answering `moved` like `sendAction`,
zod closed input:
- `approveAction({ plan, shown, leftOut, store })`: `send()` opens the build turn holding the full 40 credits (no short
  reserve: "Approve is off below the most a turn can use"), with `app_studio_plan_approve` in the same transaction; the
  agent's message is built on the server from the approved items, never from the browser. Refusals: `late`, `moved`,
  `busy`, `not_allowed`, and Send's credit refusals (the card's Not enough credits, Budget paused).
- `discardPlanAction({ plan, store })`, `discardVersionAction({ deployment, store })`.
- `stopBuildAction({ store })`: Writing ends the person's session (today's `stop`); Queued calls `app_site_stop`;
  otherwise `building`.
- Build again is `approveAction` on a plan that ended unbuilt; Plan again and Ask the agent to fix fill the box and
  never send (owner call 7, 2026-12-02).
Files: `src/app/(partner)/partner/studio/actions.ts`, `src/lib/studio/sessions.ts`, `src/lib/studio/plans.ts` (new).
Tests: actions.test (every action refuses a Builder, another store, a bad input), `src/lib/studio/__tests__/plans.int.test.ts`
(approve opens one turn and one audit row; a refusal returns every credit). Verify: `npx vitest run src/lib/studio && npm run check:actions`.
Reviewer: security-reviewer, tenancy-auditor.

**3·5 The page picker's read.** `GET /partner/studio/pages?store=&q=&after=` (the Orders rows pattern): cross-site
refused, `requireStudio`, the store pin, a per-person limit (`LIMITS.studioPagesUser`, fails closed), `private,
no-store`. Through the Studio bind (or the Builder's Actor): `pageSearchWith(tx, tenantId, q, after)` in
`src/lib/queries/catalogue.ts`, the SQL `builder.ts` and `catalogue_find` share: `id, handle, title, status` only, 20+1
rows, no counts, keyset on `products_tenant_updated`; collections and content pages the same shape. No term: Home,
Shop all, Bag, then the 5 most recent of each kind. Uncached and keyed by the bound store, never the Storefront API's
cached tree (tenancy review). EXPLAIN at 5,000 products in the plan's As built.
Files: `src/app/(partner)/partner/studio/pages/route.ts`, `src/lib/queries/catalogue.ts`, `src/lib/queries/builder.ts`,
`src/lib/queries/studio.ts`, `src/lib/db/rate-limit.ts`, `scripts/check-actions.mjs` (ENTRY_POINTS).
Tests: `src/lib/queries/__tests__/page-search.int.test.ts` (another store's rows never; 21 rows at most; Hidden for a
draft), route test. Verify: `npx vitest run src/lib/queries && npm run check:actions`. Reviewer: speed-reviewer, tenancy-auditor.

**3·6 Reads for the card.** `studioChat` returns each plan message with its items, its base version, its state's rows
(the build turn's times, its deployment's times and failed code) and `app_studio_room()` once a poll; `sitePreviewWith`
selects `plan_id` and `discarded_at` and the card's shown preview skips discarded rows; `LATEST_COMMIT` skips them too.
The top row's "Asha is building v10" reads the in-flight plan's maker's first name through the bind (partner people's
names only, never the store's).
Files: `src/lib/queries/studio.ts`, `src/lib/queries/sites.ts`, `src/lib/studio/with-studio.ts`, `src/domains/sites/preview.ts`.
Tests: `src/lib/studio/__tests__/sessions.int.test.ts`, preview.test. Verify: `npx vitest run src/lib src/domains`.
Reviewer: speed-reviewer (one poll: the plan rows ride the chat's keyset, no second transaction).

## Phase 4 · The agent and the kit

**4·1 agent.md, plan-first.** The mockup's internal rules, pilot cut: answer questions, plan changes, never write a
file before approval; `plan_propose` with a title and up to 5 changes, each with its part and scope word; an approved
build arrives as the server's message naming the items; build only those parts; whole-website parts in
`components/shared/`; no colours in code (brand values through `tokens_propose`; Approve never applies tokens, and a
partner's colours on a store with an owner still wait in `brand_proposals`); prices, products, offer rules, checkout
and policies are Console's (a plan with only a console line); dated content goes to Console (banner space only); one
question first when a request could mean one page or all, unless a page came with the message; continue from the
newest preview; never generate every product page at build; find products with `catalogue_find`. Banned words
extended (line 82): tool, token, record, proposal, git, GitHub, branch, commit, repository, deploy, Vercel, session,
Anthropic, Starter 0, file path, archive, tar.
Files: `studio/agents/frrata-agent/agent.md`, `src/domains/studio/policy.ts` (the policy check:studio reads).
Tests: `src/domains/studio/__tests__/runtime-rules.test.ts`. Verify: `npm run check:studio`. Reviewer: words-reviewer,
architecture-reviewer.

**4·2 The kit.** `kit/starter`: the header, bar, menu, product card and footer move to `components/shared/`; product,
collection, home and bag parts to their own folders; `scripts/check.mjs` fails a `generateStaticParams` in
`app/products/**` or `app/collections/**` (speed review). `partOfPath` keeps the old paths for sites seeded before.
Files: `kit/starter/**`, `kit/starter/.claude/skills/frrata-site/SKILL.md`, `src/domains/sites/parts.ts`.
Tests: parts.test (every kit file placed), e2e 92-storefront-sale (the kit still builds).
Verify: `cd kit/starter && node scripts/check.mjs` and `npm run e2e -- --only storefront-sale`. Reviewer: impact-reviewer.

## Phase 5 · The screen, built as drawn

**5·1 The plan card** (`studio/_live/plan-card.tsx`, lazy, its own Suspense boundary): badge (Plan on v8, Writing v9,
Queued, Building v9, Checking v9, Preview v9, Out of date, Stopped, Build failed, Not built, Not ready), "Up to 40
credits" (small, plan states only), the title, the five thumbnails lit by `reach`, the change list with scope words,
the Console line, the shield line, Approve and build, Choose parts (checkboxes, "Build N changes", "Keep all 3"), the
steps row, the time so far, every failure's line and "Nothing changed · vN is still on screen", one way on each, Discard.
Thumbnails are inline SVG drawn once (the mockup's `thumb`). Steps replace today's Thinking row (`steps.ts`'s words
become the mockup's five); a planning turn keeps the working line.
Files: that file, `src/components/studio/steps.tsx`, `src/domains/studio/steps.ts`, `studio/_live/studio-app.tsx`,
`studio/_live/card.tsx`. Tests: screen.test (state → card), e2e below. Verify: `npm run e2e -- --only studio-plan`.
Reviewer: design-system-reviewer, words-reviewer.

**5·2 The picker** (`studio/_live/page-picker.tsx`, lazy): the top row's button (type small, name) opening a popover at
1280 and the "Pick a page" sheet at 390; This page, Pages, Recent, search with "Showing 20 · keep typing to narrow",
groups, Hidden tag, "No pages match …" with Clear search; 250 ms debounce. Picking moves the preview frame
(`pagePath`) and puts the composer's chip "This page: …" (× back to the whole website). Page tabs leave the stage.
Files: that file, `studio/_live/top-parts.tsx`, `studio/_live/stage.tsx`, `src/domains/studio/screen.ts`.
Tests: screen.test (`pagePath`), e2e. Verify: `npm run e2e -- --only studio-picker`. Reviewer: design-system-reviewer, speed-reviewer.

**5·3 The panel and the top row.** Pages tab: the thumbnails, the parts with their scope and Changes or Changed, the
Console line, "No plan yet"; Versions: rows with who and when, Discarded; the top row's chip (Preview vN, Writing v9,
Asha is building v10); the moving line while a build runs; no website yet.
Files: `studio/_live/panel.tsx`, `studio/_live/top-parts.tsx`, `src/domains/studio/screen.ts`.
Tests: screen.test, e2e. Verify: `npm run e2e -- --only studio-plan`. Reviewer: design-system-reviewer.

**5·4 Flows.** `e2e/flows/107-studio-plan.mjs` (on the Studio fakes: plan, choose parts, approve, writing, queued,
building, slow, checking, ready, discard v9; each failure; out of date; a teammate building; a Builder waiting; Stop in
Writing and Queued, none in Building; another store's plan id refused), `e2e/flows/108-studio-picker.mjs` (open on this
page, search, no results, Hidden, the chip reaches the agent's message, phone sheet). Shots at 1280 and 390 of every
state; 96, 99-studio-agent, 99-studio-pentest and 106 moved to the new screen.
Files: those, `e2e/README.md`. Tests: the flows. Verify: `npm run e2e -- --only studio,studio-agent,studio-pentest,site-preview,studio-plan,studio-picker`.
Reviewer: e2e-runner, mockup-parity-reviewer.

**5·5 Weight.** The Studio page stays under 133.4 kB first load; the card, picker and panel load after the first paint.
Verify: `npm run build`. Reviewer: speed-reviewer.

## Phase 6 · Release
**6·1** `release-agent`: merge main, gates, flows, push. Apply 0213 and 0214 through the Supabase API (`scripts/prod-migrate.mjs`)
before the push. **6·2** Owner step: the new agent version (below). Between the push and the new version Studio refuses
new starts (the drift check compares the tool list); the test store is staff only. **6·3** After live:
`drizzle/0215_studio_plans_contract.sql`, first line `-- apply: after-live`, drops `app_site_request` and
`app_site_push_result` v1 once the new build serves. **6·4** `get_runtime_errors` for Studio within the hour and the next day.

## After the pilot
- Layouts (a named product page design, products joined by id) with Keep or Apply to these too, and the Pages panel's
  Layouts block; Only this product and Only this collection (page-scoped one-offs).
- Restore a version (from v8, makes v12) once publishing exists.
- Console's Website versions list (who built, which firm, when approved), read-only for the store's own people.
- Time left from this website's last 5 ready builds ("About 2 min" until 3 exist), slow at 2× the median and never under
  3 min, a build that changed the lock file as its own class, and "Usually N credits" from the same history.
- A Lead approving a Builder's plan from their own screen (not drawn).

## Deviations
| Mockup element | What was built | Reason | Owner seen |
|---|---|---|---|

## Practices recorded in skills
- **UI/UX** (this commit): `frata-design-language` reference/admin-and-partner.md § Partner workspace, "Studio plan,
  approve, build" (10.12.0).
- **Architecture** (with 2·3 and 3·4): `frata-architecture` reference/studio.md, § Plans: a plan is a store row,
  approved and built through definers, one in flight a store under the site's row lock, `studio.build`, the page on
  the turn, the build turn opened with the approval.
- **Performance** (with 3·5): `frata-architecture` reference/speed.md, the picker's keyset read and its limit.
- **Testing** (with 0·3): a definer replaced by a v2 is first pinned by an int test of v1's answers.

## Repetitive work → agents and scripts
| Chore | Done by hand | Becomes |
|---|---|---|
| Keeping partner-visible Studio words free of supplier names | twice (Studio screen review, this plan) | a test in words.test (1·1) |
| Placing every starter file in a plan part | once per kit change | parts.test walks `kit/starter` (2·1) |
| Re-registering the agent after agent.md changes | three times | owner step today; a `scripts/studio-agent.mjs --print` that prints the version's diff is the next candidate |

## Owner steps
1. Register the new agent version (version 3): `client.beta.agents.update` with the repo's SDK from the
   `frata-studio-eval` environment, from `studio/agents/frrata-agent/agent.md` as of 6·1, read back field by field; then
   set `STUDIO_AGENT_VERSION` in Vercel (Production) and redeploy (`docs/setup.md` § Owner steps from the Studio and
   one-address decisions, item 3).

## Owner decisions to confirm
1. **Shop all and Bag.** The mockup draws "Shop all only" and "Bag only"; the cut's list has four words. Recommended:
   add the two (one line each in `SCOPES`), else the agent can't plan a Bag-only change.
2. **History.** Time left and "Usually N credits" are after the pilot (the cut table); the pilot shows the time so far
   and "Up to 40 credits", slow at a fixed 3 min. Recommended: keep the cut.
3. **Restore vN · Later.** Drawn as an off button in Versions; Restore is after the pilot and the design language has
   no "coming soon". Recommended: leave it out, as a Deviations row.
4. **A build holds the full 40 credits.** "Approve is off below the most a turn can use": no short reserve for a build
   turn. Recommended: yes.
5. **Stop in Queued after the push.** The host still builds (no token); its result is never shown. Recommended: accept.
