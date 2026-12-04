# V2a: one partner's agent builds a site into its own repository and sees it on a preview link
Status: active (phases 0–1, pilot cut) · Date: 2026-11-24 · Re-cut 2026-12-01 · Lane L (`claude/lane-l-sites`) · For the owner, through the orchestrator
**Mockup:** none — phases 0–2 add no screen of their own (Studio's preview pane, Checks and Code tabs are drawn and approved in `docs/mockups/2026-11-22-studio-workbench.html`); phase 3 (publish) needs V2a·8's mockup first
**Approved:** owner, 2026-12-01 ("go with your recommendations"): phases 0–1, pilot cut (§ Pilot re-cut), for one staff-run test store, with the hand go-live deviation; phases 1b–3 not approved
**Review:** architecture-reviewer CHANGES NEEDED (2 blockers, 5 majors, 5 minors; phase 0 shape not certain as drawn), all folded in, 2026-11-24
**Review:** security-reviewer FIX BEFORE MERGE (2 high, 4 medium, 3 low; phase 0 safe with 6 constraints), all folded in, 2026-11-24
**Review:** tenancy-auditor FIX BEFORE MERGE (1 high, 5 medium, 2 low; no reachable cross-store path), all folded in, 2026-11-24
**Review:** speed-reviewer WITHIN BUDGET with conditions (3 high, 4 medium, 4 low), all folded in, 2026-11-24
**Review:** unit-economics-reviewer NEUTRAL for merchants, NEUTRAL to HURTS Frrata (pilot turns are Frrata's cash); figures corrected, 2026-11-24

Adds to `docs/plans/2026-11-12-studio-build.md` § V2a and `docs/plans/2026-11-22-studio-workbench.md`; where it is narrower
it says so in § Narrows. Decisions it stands on: ADR-0017 § The decision as it stands (Vercel; one new Pro team
`frrata-sites` when the fleet is built, nothing of it in `frata`'s team), ADR-0016 as amended (GitHub organisation
`FrrataGit`), ADR-0019's 2026-11-24 amendments (stores on `frrata.online`, previews on `frratapreview.online`, the public
site on `frrata.shop`), ADR-0020 (Studio's agent), ADR-0018 (build keys).

## In short (for the owner)
- **What you get, in order; you can stop after any phase:** (1) one partner, in Studio, has the agent write a site from
  the starter into that site's own GitHub repository and sees it built on a private preview link; (2) every preview kept
  as a version, with "go back to this one"; (3) publish, outlined only: it waits on the secure payment frame (P3) and the
  address work (P5).
- **The smallest path keeps the fleet service for later.** For one site, Vercel's own GitHub link in the new
  `frrata-sites` team builds what Frrata's server pushes; GitHub tells Frrata the preview is ready. No Vercel token is
  made in phase 1 (the `frata` team's existing domains token, accepted-findings row 1, is unchanged). The fleet comes
  at the second or third site.
- **Monthly running cost, phase 1** (₹103.40 a dollar loaded, ex GST): **about ₹2,570 whether 1, 3 or 10 sites**, because
  Vercel Pro's $20 of included usage covers the builds. On top, **Frrata pays the agent's model cost while Studio is
  staff-only**, up to the `studio-eval` workspace limit: **₹10,340 a month** at $100. Each extra person who needs a Vercel
  and a GitHub seat adds ₹2,482. Phase 2 adds almost nothing. Phase 3 is not priced until 30 days of real traffic.
- **Build size:** phase 0 small (one lane, after two spike answers); phase 1 medium (one lane, about two weeks); 1b medium
  (one lane); phase 2 small to medium (one lane); phase 3 large (two lanes, after P3 and P5).
- **The small build asked for now (the `sites` tables) is held**, not built: the reviews changed its shape in four places
  and two of them hang on facts only the accounts can show (§ Build C).
- **What we need from you, and when:** § Owner steps. Before phase 1: `FrrataGit` on GitHub Team, the session App, a
  read-only Fleet App with no key yet, `frrata-sites` (Pro, spend limit on), `frratapreview.online` (one year), and which
  partner and store are the pilot. Names and ids only, never a key in chat.

## Where things stand (2026-11-24, read from the repository)
| Piece | State | Where |
|---|---|---|
| Studio's agent loop, tools, `asTurn`, binds, credits ledger | built (V3a; staff only, `STUDIO_OPEN=staff`) | `src/lib/studio/**`, drizzle/0166–0169 |
| `HostingPort` | stand-in: `requestPreview` answers `not_available`, `latest` null | `src/lib/studio/hosting.ts` |
| Repository for a session | none: Starter 0 is a session file, code lost at the session's end | V3a plan line 51; V3a·7 waits |
| `sites`, `site_deployments` | not built; proof § 90 is still free | this plan, phase 0 |
| Build keys | built (G·2) for `session` and `developer` only; **nothing mints a preview key** | `src/lib/studio/sessions.ts:160`, `device.ts:142` |
| Accounts | none: `FrrataGit`, the Apps, `frrata-sites`, `frratapreview.online` | `docs/setup-studio-hosting.md` |
| Spike items blocked on set-up | 2, 4, 8, 9, 13, 14, 15 | `docs/research/2026-11-22-studio-agent-spike.md` |

## The shape of the smallest path
```
Studio (frata, bom1)                         GitHub: FrrataGit                        Vercel: frrata-sites (Pro)
 sandbox: repo mounted with a READ token,     site-<8 of id>, branch studio/<session>  Vercel's GitHub link builds
   no GitHub host allowed (it cannot push)    ruleset: main closed to everyone          studio/* only (never main
 turn end: outbox site.build ──server push──▶   but the Fleet App (needs Team)          until phase 3); env: the
   path policy + lockfile allow-list first,                                           preview key (Preview, Sensitive)
   token: this repo, contents:write, ≤1 h                                             Deployment Protection on
 /api/webhooks/github ◀── deployment_status ── (Fleet App webhook, HMAC; Vercel's bot as creator, URL host pinned)
   stored with its store, 200, processed later → site_deployments row; then the gate, outside any transaction
 Studio: preview card; "Open preview" through a share link (spike 15 decides which kind)
```
Frrata's server is the only writer of the repository (security H2), and only at a turn's end through the outbox
`site.build` row (architecture major: the row exists before the request; one build in flight; the daily cap and the
credit count hold).

## Phase 0 · The data model (V2a·1) — held until spike items 2 and 15 and one webhook payload are read
Shape after the reviews (what will be built; § Build C says why not today). Migration number taken at build time.
- **`host_teams`** (platform scope, no grant to any role, RLS on, restrictive `definer_only`): `slug` unique,
  `external_id` (Vercel `team_…`) unique **not null**, `role` in (`console`, `sites`, `fleet`, `staging`), a partial unique
  index where `role = 'console'`. Seeded with the console team **and its id**, which the owner sends.
- **`sites`** (tenant-policied): `tenant_id` `on delete restrict`; `unique (tenant_id) where closed_at is null` (a closed
  site is history; a new team means a new row, which is how V2a·11's move is recorded); `unique (tenant_id, id)`;
  `host_team_id`; `repository_id` (GitHub's numeric id) unique; `host_project_id` (`prj_…`) unique; `created_at`,
  `created_by` (from the bind, never an argument), `built_by_partner_id` (history, no check reads it), `closed_at`. The
  repository name is derived (`site-<first 8 of the id>`), not stored.
- **`site_deployments`** (tenant-policied): composite FK `(tenant_id, site_id)` → `sites`; `unique (tenant_id, site_id, id)`;
  `session_id` (nullable, Studio's session); `cause` in (`agent`, `person`, `patch`, `rollback`); `commit_sha` CHECK
  `^[0-9a-f]{40}$`; `branch` CHECK pattern and length; `source_deployment_id` (GitHub's deployment id, bigint, unique,
  null until reported); `host_deployment_id` (`dpl_…`, nullable, unique); `url` (nullable, CHECK https on `*.vercel.app` or
  `*.frratapreview.online`); `created_at`, `building_at`, `ready_at`, `failed_at`, `failed_code`, `canceled_at`;
  `checks_passed`, `checks` (jsonb, CHECK ≤ 64 kB), `checks_version`, `checked_at`. **State is derived** by one pure
  `deploymentState()` (`src/domains/sites/state.ts`: requested, building, ready, failed, canceled, stale after 15 minutes
  building, superseded when a later row of the site exists) with a SQL mirror in one file and a parity test.
  Index `(tenant_id, site_id, created_at desc, id desc)` serves `latest()`, Versions' keyset and the kept-10 count;
  one-in-flight is a partial unique on `site_id` for rows Frrata requested and not yet reported, never for every push.
- **`site_selections`** (tenant-policied, append-only; replaces the pointer column, architecture § 1, after
  `shop_theme_publishes` in drizzle/0033): `site_id`, `deployment_id`, `kind` in (`preview`, `live`), `at`, `by`; FK
  `(tenant_id, site_id, deployment_id)` → `site_deployments`. The shown preview is the newest `preview` row; phase 3's
  live and rolled-back states come from the same table. Phase 0 creates it; phase 2 writes it.
- **Grants:** every table revoked from public, anon, authenticated, service_role, frata_admin. `frata_app`: `select`
  only on `sites`, `site_deployments`, `site_selections` (no INSERT, UPDATE or DELETE). `frata_builder`: named columns
  only, never `created_by`, `repository_id`, `host_project_id`, `host_team_id` or `checks`, under `builder_rows` /
  `builder_only`, in a migration file named `_sites` that `check:tenant` § 7b learns, with a rule that these tables get
  only `select` to frata_app and `host_teams` none. No `partner_only` policy: the site is the store's, its owners read it
  (consequence written down: a new partner's Studio sees the old partner's site).
- **Definers** (each `search_path = ''`, revoked from public, anon, authenticated, service_role, frata_builder,
  frata_admin; `proconfig` checked in the proof):
  - `app_site_create()`: store from `app_current_tenant()`, person from Studio's bind (`no_bind` without it), team = the
    one `sites` row (the caller names none). Refuses `no_store`, `no_bind`, `no_team`, `site_exists`, and, when that row is
    the console's, `console_taken` and `console_partner` (ADR-0017 rule 3). Callers pinned in `check:studio`. Frrata's own
    sites get an Admin definer later.
  - `app_site_register(site, repository_id, project_id)`: set once, refuses an overwrite; reached by staff through an
    Admin action (passkey in the last 5 minutes), never by SQL run as `postgres`.
  - `app_site_request(session)` (phase 1): the requested row, from the bound turn.
  - `app_site_deployment_seen(webhook_event_id)` (phase 1): reads the stored event; finds the site by `repository_id`
    with `closed_at is null`; matches the row on `(tenant_id, site_id, …)` from that site; refuses `deployment_elsewhere`;
    fills only null timestamps (out-of-order deliveries are safe); sets no tenant; returns a code and ids.
  - `app_site_checks(deployment, verdict, version)` (phase 1): the only writer of the check columns, called only from the
    gate module.
  - `app_site_preview_set(deployment)` (phase 2): refuses a row not ready, not this site's, not passed, or outside the
    kept window.
- **Proof § 90:** two stores, a site each; frata_app insert, update, delete refused on every table; cross-store reads
  zero; frata_builder sees named columns only and nothing without `member_role = 'builder'`; § 82 gains the columns; the
  selection FK refuses another site's or store's deployment (as postgres); second open site refused, a closed one allows
  a new row; console-team refusals; unbound refusal; definers refused to every role but their callers; `host_teams`
  unreadable by frata_app, frata_admin, frata_builder; about 10k seeded deployments and an Index Scan asserted for
  `latest()` and the webhook match.

## Phase 1 · One partner, one site, built on a preview link
| # | Task | Verify |
|---|---|---|
| 1·0 | **Spike first (two days):** items 2 (App token mount; a push from the sandbox fails), 4 (instruction files), 5, 8, 9 (`next build` time and memory), 14 (ruleset: only the Fleet App updates `main`), 15 (share links: which bypass exists without a token), plus Vercel building a bot-authored commit, and one real `deployment_status` delivery read (fields, size, states, the creator, how a cancelled build reports). `integration-researcher` dates each into `frata-integrations` | the spike report's rows passed or answered |
| 1·1 | Phase 0's migration (Build C), on the spike's answers | `npm run verify:tenancy`; `npm run check:migrations`; `npm test` |
| 1·2 | `src/lib/queries/sites.ts`: the store's site and latest deployments through `withTenant` and `ctx.reads`; lists never select `checks`; the read closed before any fetch | `npx vitest run src/lib/queries`; `npm run check:tenant` |
| 1·3 | **Repository and project by hand, once:** `FrrataGit/site-<8>` from the starter template (never forked); the session App, Vercel's App and the Fleet App installed on it only (never the template, `spike-fixture`, `frata` or the fleet's); the ruleset on `main`. In `frrata-sites`: bom1, protection on, production builds off until phase 3, build only `studio/*`; the preview key (1·4) as a Preview, Sensitive variable. Staff register ids through `app_site_register` | the checklist (`docs/setup-studio-hosting.md` § 8, new), ticked |
| 1·4 | **The preview key:** a new kind minted by an Admin action (passkey fresh, audited), shown once to staff, 30-day expiry with a rotation date on the site, one per project (a deviation from ADR-0018's "one key per preview deployment", written there) | `npx vitest run src/lib/storefront-api`; `security-reviewer` on the diff |
| 1·5 | **Tokens** (`src/lib/studio/github.ts`, `fetchWithTimeout`): a **read** token for the session's mount and a **write** token for the server's push, each for one `repository_id` read from `sites` on the bound store, contents only, ≤ 1 hour, revoked after use; the App's key through `secret()`, one module | `npx vitest run src/lib/studio` on `e2e/fakes/github.mjs` (new) |
| 1·6 | **The mount:** Managed Agents checkout of `studio/<session>` at the head Frrata read, with the read token; the sandbox allows no GitHub host; the instruction check at that SHA, `.claude/` compared with the starter's hash | spike 2 and 4 rows; `npx vitest run src/lib/studio` |
| 1·7 | **The push, at a turn's end only:** `requestPreview` writes `app_site_request` and an outbox `site.build` in the tool's bound write; the sender reads the session's files, applies the **path policy** (refuses `vercel.json`, `.npmrc`, `package.json` scripts, `.claude/**`, `.github/**`, `CLAUDE.md`, `AGENTS.md`), compares the lockfile with an allow-list, then commits and pushes with the write token; one in flight a site, a newer request replacing a queued one; the 20-a-day cap | `npx vitest run src/lib/sites src/lib/studio` |
| 1·8 | **`/api/webhooks/github`** (ENTRY_POINTS): body cap set from the measured payload (likely 64 kB) before parsing; `X-Hub-Signature-256` compared with `timingSafeEqual` on the raw body; only `deployment_status`; the Fleet App's installation id and Vercel's bot as `deployment.creator` pinned; our key `github:<X-GitHub-Delivery>`; stored with its store (one lookup on `repository_id`, Mux's pattern; `'github'` added to `app_pending_event_shops`), 200 at once; processed in `after()` and by `/api/cron/drain` through `app_site_deployment_seen`; payload trimmed to state, ids, SHA, URL; rows still building after 15 minutes looked up by the drain | `npx vitest run src/app/api/webhooks src/lib/sites`; `npm run verify:tenancy` |
| 1·9 | **The gate, the pilot's cut of V2a·6:** after `ready` is committed and its transaction closed, the server fetches home, a product and a collection page from the row's URL only if its host is this project's `*.vercel.app` (`redirect: 'manual'`, 5 s each, 20 s total, 1 MB a body, no script from another origin), runs the output checks, and writes through `app_site_checks` once (`checked_at is null`); never inside the drain's events window. The first-load limit is the shop's 120 kB (speed L10), summed over the scripts a module-capable browser fetches: `nomodule` scripts (Next's ~39 kB polyfills) are left out, and one from another origin is still refused | `npx vitest run src/domains/sites src/lib/sites` |
| 1·10 | **Studio shows it:** the preview card in our words; "Open preview" opens a new tab through the share link spike 15 chose (never the project's automation secret in a browser; that stays on the server for the gate) | e2e `site-preview` (next free number) on fakes; `mockup-parity-reviewer` on the card |
| 1·11 | **Measured for 30 days:** build minutes, the share of the $20 used, `studio-eval` spend per site | the table read by `unit-economics-reviewer` |

**What stops the agent writing outside its repository:** it cannot push at all (a read token, no GitHub host); Frrata's
server pushes one repository's files, chosen from `sites` on the bound store, with a token minted for that repository
only, after the path policy; `main` is closed to everyone but the Fleet App; the session App is installed only on site
repositories.

**What is left and accepted (proposed accepted-findings row):** code built from allowed packages can still read the
preview key during the build and send it out; the key reads only that store's public data and drafts and expires in 30
days; Vercel spend management on `frrata-sites` caps a build loop.

**Pilot cut (one site). Can be cut:** the fleet and every Vercel API call; the preview domain on the preview (Vercel's
protected URL until 1b); the site in Studio's pane (a new tab instead); the gate's source checks beyond the path policy
and lockfile; Admin › Sites (V2a·10); placements (V2a·7). **Cannot be cut:** GitHub Team and the ruleset on `main`;
the server as the only pusher; the path policy and lockfile allow-list; per-use, one-repository tokens; Deployment
Protection; the webhook's HMAC, pins, cap and stored-first path; the console-team refusals; proof § 90; the preview key
only in that store's project.

**Size:** medium, one lane (about two weeks of a worker) after the owner's phase-1 steps.

## Pilot re-cut (2026-12-01)
The owner approved phases 0 and 1 on 2026-12-01 ("go with your recommendations") for **one staff-run test store**:
House of Ayuda, slug `testing` (tenant `7e13d8c4-3c04-4ab2-b2d1-4bc3573a8ade`, unopened), the staff partner as its
partner. Frrata pays its agent turns up to $100 a month (the `studio-eval` workspace limit is the hard cap; top-ups
through `app_admin_credit_lot`). Cut from phase 1: the fleet, the preview domain (Vercel's protected URL until 1b), the
preview key kind, share links and the Safari frame spike, Admin › Sites. Read from main at bb6628a4 and this branch.

### What changed on main since 2026-11-24
- **Migrations:** main ends at `0202_outbox_prune`; `0207_checkout_slots` rides along (already applied). V2a takes
  **`0204_sites`** (generated; the name holds `_sites` for `check:tenant` § 7b) and **`0209_sites_access`** (custom:
  grants, RLS, policies, definers). Proof **§ 90** is still free.
- **K7, a Builder in Studio** (drizzle/0187, `withStudioActor`): a Builder's Studio reads as `frata_builder`, so the
  `frata_builder` column grants on `sites` and `site_deployments` have a live caller. 1·2 adds the Builder read in
  `src/lib/queries/builder.ts`; proof § 90 covers it although the pilot has no Builder; 1·10's card is read-only for one.
- **K6, the partners door** (drizzle/0185–0186): the bind is `app_studio_proved` / `app_studio_person`. `app_site_create`
  and `app_site_request` take the person from `app_studio_bound()`, as `app_studio_new_session` does, never an argument.
- **K5 / lane N credits** (drizzle/0182–0183): a turn always holds its credits; the turn-end push sits inside them. The
  "1 credit for a preview outside a turn" waits for 1b (the pilot has no outside-turn builds).
- **Lane M refusals:** `preview_build`'s `busy` and `not_available` answers and the card's failed and stale states use
  Studio's refusal pattern (our words and buttons); `words-reviewer` reads them.
- **Lane P pen test** (`docs/research/2026-11-29-studio-pentest.md`): a `github_repository` mount goes through
  Anthropic's git proxy, so the agent's `limited` network (`api.frrata.shop` only) and its drift check stay as they are.
  L-4 (a build key revoked only by the cron) applies to any key a session holds: revoke in `app_studio_end` before more
  keys are added. L-3 (a session outliving a sign-out) lets a turn-end push follow a sign-out: accepted for the pilot.
  `e2e/flows/99-studio-pentest.mjs` gains two steps: the agent's `git push` is refused, and a `.github/`, `vercel.json` or
  `package.json` scripts change is refused by the path policy.
- **Speed D8** (`src/lib/outbox/lanes.ts`): `site.build` gets a `github` lane, cap 1, ordered per shop like Mux and Vercel.
- **Build keys:** `BUILD_PURPOSES` already has `preview` (30 days, drizzle/0157); nothing mints one, and the pilot does
  not (Q3 below).

### The 1·7 design fix (the main gap)
The server reads a session's files only through `/mnt/session/outputs/` and `files.list({ scope_id })` (Managed Agents,
read 2026-12-01). So:
1. The agent writes a tarball of its worktree to `/mnt/session/outputs/` before it calls `preview_build`; the tool
   refuses (in our words) when the file is missing.
2. The `site.build` sender downloads it (size-capped), applies the path policy and the lockfile allow-list, diffs it
   against the branch head and commits through the **GitHub Git Data API** (blobs, tree, commit, update the ref
   `studio/<session>`) with a per-use write token. No git binary runs in a Vercel function.
3. The mount's read token is **rotated every turn** (`sessions.resources.update`): tokens last ≤ 1 h, sessions up to 23 h.
   A read token is what makes "the sandbox cannot push" true (the push goes through Anthropic's proxy with the mount's
   token); spike 2 proves it.

### Tasks (pilot cut)
"Now" is buildable today on fakes; "accounts" names what the real proof needs.
| # | Task | When | Model | Reviews |
|---|---|---|---|---|
| 1·0 | Spike, cut: items 2, 4, 9, 14; Vercel building a bot-authored commit; one real `deployment_status` from the Fleet App's Recent deliveries; NEW the `/mnt/session/outputs` tarball download (size, time); NEW "Promote to Production" of a protected preview rebuilds with Production env and leaves the alias public; NEW (security MED-1) the bypass echo test, below § 1·9. Spikes 8 and 15 move to 1b | accounts: GitHub Team (14), Session App key (2, 4), Fleet App webhook (payload), frrata-sites (build, promote) | Opus | integration-researcher |
| 1·1 | Phase 0 migrations `0204_sites` + `0209_sites_access`, `src/domains/sites/state.ts` with its SQL mirror and parity test, proof § 90, `check:tenant` § 7b | now (draft); held from production until 1·0 confirms the payload | Opus | architecture, tenancy-auditor, security, speed, impact |
| 1·2 | `src/lib/queries/sites.ts` (withTenant; lists never select `checks`) and the Builder read in `src/lib/queries/builder.ts` | now, after 1·1 | Sonnet | tenancy-auditor, speed, impact |
| 1·3 | By hand, once: `FrrataGit/site-<8>` seeded from `kit/starter` at a pinned SHA before the ruleset closes `main` (Q7); the three Apps installed on it only; ruleset; frrata-sites project (bom1, Ignored Build Step allowing `studio/*` only, a Preview-only Sensitive test key); ids registered (Q2); `docs/setup-studio-hosting.md` § 8 | accounts + 1·1 applied | owner + orchestrator (Sonnet writes § 8) | security (checklist) |
| 1·4 | Preview key: **cut** (Q3); a test key, Preview env only, rotated by day 30 | — | — | — |
| 1·5 | `src/lib/studio/github.ts`: App JWT, per-use one-repository installation tokens (read for the mount, write for the push), contents only, ≤ 1 h, revoked after use; the key through `secret()`; `fetchWithTimeout`; `e2e/fakes/github.mjs` | now on fakes; real: the Session App key + installation id | Opus | security, impact |
| 1·6 | The mount in `start()` (read token, checkout `studio/<session>` at the head Frrata read), rotation each turn, the instruction-file check, `.claude/` against the starter's hash | spike 2 and 4 | Opus | security, architecture, impact |
| 1·7 | The push at a turn's end (the design fix above): `app_site_request` + outbox `site.build` in the bound write; tarball → path policy (pure, `src/domains/sites/`) → Git Data API commit; one in flight; 20 a day; `github` lane; callers pinned in `check:studio` | now on fakes | Opus | security, architecture, speed, impact |
| 1·8 | `/api/webhooks/github`: cap, HMAC on the raw body, `deployment_status` only, installation and Vercel's bot pinned, key `github:<delivery>`, stored with its shop, `'github'` in `app_pending_event_shops`, `after()` + drain through `app_site_deployment_seen`, stale after 15 min | now with a recorded fixture; pins from 1·0 | Opus | security, tenancy-auditor, speed, impact |
| 1·9 | The gate, pilot cut: home, a product and a collection from `<project>.vercel.app` only, with the Protection Bypass for Automation header (Q4); output checks; first load ≤ 120 kB; `app_site_checks` once, never inside the drain's window | now on fakes; real: the bypass secret | Opus | security, speed |
| 1·10 | Studio's preview card (the approved workbench mockup) and "Open preview" in a new tab at the protected URL (the pilot person's frrata-sites seat opens it); read-only for a Builder; e2e `site-preview` | now on fakes | Sonnet | mockup-parity, words, design-system, e2e-runner |
| Go-live | The hand step (Deviations row 1) | 1·3 + a preview whose checks passed | owner | security (the step as written) |
| 1·11 | 30 days measured: build minutes, the share of the $20, `studio-eval` spend | after go-live | Sonnet | unit-economics |

Order: 1·1 (draft), 1·2, 1·5, 1·7, 1·8, 1·9, 1·10 now; then, as accounts arrive, 1·0, 1·1 finalised and applied, 1·3,
1·6, the real end-to-end run; then the hand go-live. `impact-reviewer` on every diff; `release-agent` at release.

### 1·1 as built (2026-12-01; held from production until spike 1·0)
`drizzle/0208_sites.sql` (generated) and `drizzle/0209_sites_access.sql` (custom), proof § 90, `check:tenant` § 7b/§ 7c.
Where it differs from § Phase 0, with why:
- **`app_site_push_result(outbox, sha, failed_code)`** (the claimed row since 1·1b), a sixth definer: the 1·7 design fix commits on the server, so
  the SHA is known only after the push; the sender records it (or why it pushed nothing) before the webhook can match
  the row. `site_deployments` gains `pushed_at` with `commit_sha` (one CHECK: both or neither).
- **ADR-0017 rule 3 is a trigger on `sites`**, not a branch of `app_site_create`: the create definer only ever picks the
  one `sites` team, so the console refusals (`console_partner`, `console_taken`) bind every writer instead.
- **A Builder never builds:** `app_site_create` and `app_site_request` refuse a bound Builder (`not_allowed`; K7's cards
  are read-only). A Builder reads named columns of `sites` and `site_deployments`, never `site_selections`.
- **One in flight:** a newer request cancels a queued row not yet pushed, fails a pushed one unheard of for 15 minutes
  (`stale`), else answers `busy`; 20 a site in any 24 hours.
- **The site row is made at the first preview** (1·7 calls `app_site_create` when the store has none), then staff make
  `FrrataGit/site-<8 of its id>` and register it (1·3, Q2); until then a request answers `not_registered`.
- **CONFIRM AT 1·0:** the payload paths `app_site_deployment_seen` reads (`deployment_status.state`,
  `deployment.{id, sha, ref}`, `repository.id`, `deployment_status.environment_url`); whether a `dpl_` id is carried
  (`host_deployment_id` stays unwritten); how a canceled Vercel build reports. The `host_teams` row for frrata-sites
  (role `sites`) is added to 0209 before it is applied, once its team id is sent; the console's
  (`team_bqC0of2bJVsfNi2b8fKOPaEx`) is seeded.

### 1·1b review fixes (2026-12-01; tenancy and security reviews of V2a·1–2, still held from production)
0208 and 0209 were edited in place (applied nowhere); proof § 90 covers each fix, with a planted fault for each.
- **ADR-0017 rule 3 from both sides:** a trigger on `partner_links` (insert, and an update putting `removed_at` back to
  null) refuses a live link while the store's open site is in the console's team (`console_site`); `app_site_request`
  and `app_site_push_result` refuse a site outside the `sites` team (`wrong_team`). The console triggers lock the
  console's `host_teams` row first, and a close always goes through (the way out).
- **One login a definer:** `app_site_create` and `app_site_request` stay frata_app's (the `preview_build` executor);
  `app_site_push_result`, `app_site_event_store` (new), `app_site_deployment_seen` and `app_site_checks` are
  `frata_studio_cron`'s only (0186's runner login; `DATABASE_URL_STUDIO_CRON`). `check:tenant` § 7d fails any other grant
  of an `app_site_*` function; `check:studio` pins each to its file (paths below are the plan's, not built yet).
- **`app_site_push_result(outbox, sha, code)`** takes the claimed `site.build` outbox row (the store's own, unsent;
  payload `{"deployment": "<id>"}`) and reads the deployment from it; `already` only for the same SHA, else `conflict`.
- **GitHub's deliveries** are written only through `app_site_event_store(payload)` (pins, trim, key
  `github:deployment_status:<deployment_status.id>`, the store of the open site holding the repository); frata_app's
  `webhook_insert` and `webhook_update` exclude `github` (every other provider as before, proved). The seen definer
  checks the pins again and marks the event processed itself (our code as `last_error`; `no_deployment` waits 15 min).
- **Preview URLs:** kept only on `*-<slug>.vercel.app` of frrata-sites' team (`app_site_url_ok`, also the CHECK), the
  slug the one constant `app_sites_team_slug()`; the `host_teams` `sites` row is seeded from it. **CONFIRM AT 1·0:** the
  owner sends the team slug and team id; both placeholders (`confirm-at-1-0`, `team_CONFIRMAT10`) are replaced in 0209
  before it is applied. Also CONFIRM AT 1·0: the pinned paths in `app_site_event_refused` (installation 185265402,
  `deployment.creator.login` `vercel[bot]`, `deployment.environment` "Preview" or "Preview – <project>").
- **Stale** is measured from the build's start, else the push, else the request, in `state.ts`, its mirror
  (`app_site_deployment_state` gained `p_pushed`) and the request; `sql-drift.test.ts` pins all three.

### 1·6 as built (2026-12-01; on fakes, waits for spike 2 and 4 on the real accounts)
`src/lib/studio/mount.ts` (the one new importer of the GitHub client), `src/domains/sites/instructions.ts`, Send in
`src/lib/studio/sessions.ts`. Where it differs from the task row, with why:
- **The mount replaces Starter 0's file only for a store whose open site is registered** (`siteMountWith`, which also names the commit a new chat continues from: the site's newest good commit, owner 2026-12-04); a store
  without one, or a server without the session App's key (`not_configured`: a preview, a local run), keeps the file.
  Any other refusal (instruction files differ, no head, GitHub unavailable) fails the start.
  A Builder's session keeps the file too (found by e2e 99-studio-agent K7 at 1·7: its bind reads as frata_builder, which
  holds no grant on `sites.repository_id`; a Builder never builds, K7).
- **The checkout is a commit**, the head read with the read token itself: `studio/<session>` when a push made it, else
  `main`. The instruction check compares every `.claude/**`, `CLAUDE.md`, `CLAUDE.local.md` and `AGENTS.md` path at that
  commit (any depth, without case) with kit/starter's git blob SHAs (`starterBlobs`); the token is revoked on a refusal.
- **Rotation each later Send** (`sessions.resources.update` after listing the session's resources); a failed rotation
  is logged and the turn goes on (the clone is made; the sandbox never pushes), the unused new token revoked.
- **DECIDED: the mount token's value is not kept**, so the token a rotation replaces and the session's last one are not
  revoked; each ends within the hour it was minted for. Keeping them needs a live repository credential at rest (sealed
  under `PAYMENT_KEYS_SECRET`), a migration on the live `studio_sessions` and two definers, for a token that is
  read-only, for one repository, never in the sandbox and useless once the cron archives the session. The 1·5 lines "a
  rotated mount token revokes the old one; the last is revoked in `app_studio_end`" stay open for the owner and
  `security-reviewer` to accept or send back.

### 1·7 as built (2026-12-01; on fakes)
`src/lib/studio/tools/preview-build.ts`, `src/lib/studio/hosting.ts` (`sitesHosting`), `src/lib/sites/build-sender.ts`,
`src/domains/sites/{tar,policy}.ts`, the `github` lane, the agent file (a new agent version). Where it differs, with why:
- **The tool's two writes:** the first makes the store's site at its first preview (`app_site_create` in a savepoint;
  `site_exists` is fine) and commits even when nothing else happens, so staff can register the repository; then the
  archive is checked outside any transaction (a listing, one more look after 2 s for the outputs' indexing lag); then ONE
  write holds `app_site_request` and the outbox row. A store not registered answers "not set up" before any archive check.
- **The path policy is an allow-list:** `app/`, `components/`, `lib/`, `public/`, `styles/` with listed file kinds;
  any other path must be byte-for-byte the base's or absent (an absent one is kept, never deleted); a difference refuses
  the whole push (`path_policy`). So `package.json` and its lock file never change in the pilot: the lock-file allow-list
  is "no change". Root `next/postcss/tailwind.config.*` in the archive must equal kit/starter's (`build_config`).
- **Refusals are the deployment's `failed_code`** through `app_site_push_result(outbox, null, code)` and the row ends
  sent (no dead letter): `no_archive`, `archive_*`, `path_policy`, `build_config`, `no_changes`, `no_head`,
  `not_configured`, `github_refused`. GitHub or Anthropic unavailable retries (the same commit each time).
- **`already` also moves the ref** to the recorded SHA (the security list says only on `pushed`): `already` means the same
  SHA, recorded by an attempt that died before the ref moved; without it that row's commit never reaches its branch. A
  retry of a row with `pushed_at` set skips the download and moves the branch to the recorded commit only.
- **The commit's fixed date** is the deployment's `created_at` (whole seconds); its message `Studio preview <8 of id>`.
- **Agent file:** `preview_build` described; the prompt says where the site is (`/workspace/site`, read-only for git;
  else Starter 0 under `/mnt/session/uploads/` or `/workspace`), the allowed folders, and the exact `tar -czf` to
  `/mnt/session/outputs/site.tar.gz` before `preview_build`. **A new agent version:** the owner (or the orchestrator with
  the owner's word) runs `ant apply` from `studio/agents/frrata-agent/` in `frata-studio-eval` and sets
  `STUDIO_AGENT_VERSION` in Vercel (Production) to the version it prints; until then `agentMatches` still passes (it
  compares the policy, not the prompt) and sessions run the old prompt, which says previews aren't available.

### Constraints the later tasks carry (security and tenancy reviews, 2026-12-01)
Each task's reviewers tick its list before the task closes.

**1·5 — tokens (`src/lib/studio/github.ts`)**
- [ ] Every installation-token request carries `repository_ids: [sites.repository_id]` and `permissions: { contents: read | write }`; the answer names exactly that one repository and those permissions, else the token is revoked and the call refused.
- [ ] Installation 185265239 is a constant in code; the repository is addressed by its id, never by `repoName()` (eight hex characters can collide).
- [ ] The Session App is private, with contents and metadata only: no `workflows`, `administration` or `actions`.
- [ ] The base URL is api.github.com in production; the JWT, a token or a GitHub error body is never logged.
- [ ] Each token is revoked in `finally`; a rotated mount token revokes the old one; the last is revoked in `app_studio_end` (pen test L-4).

**1·7 — the push (`src/lib/studio/tools/preview-build.ts`, `src/lib/sites/build-sender.ts`)**
- [ ] The executor writes `app_site_request` (and `app_site_create` when the store has no site) and the outbox `site.build` (`{"deployment": id}`, dedupe `site.build:<id>`) in the tool's one bound write; no other file calls them (`check:studio`).
- [ ] The sender runs `app_site_push_result(outbox id, …)` as `frata_studio_cron` (`withCronTenant`, the store from the claimed row), never as frata_app.
- [ ] Order: build blobs, tree and commit; then `app_site_push_result(sha)`; move the ref only on `pushed`, `force: false`, only to the row's own `studio/<session>`.
- [ ] Fixed commit dates, so a retry produces the same SHA (`already`); `conflict` is dropped, never forced.
- [ ] The repository id comes from `sites` through the deployment row, never from the outbox payload.
- [ ] The tarball is read by the session's vendor id from the bound store and a fixed file name; compressed size, unpacked size and entry count capped.
- [ ] Regular files only; no absolute paths, `..`, backslashes or NUL; names compared without case; every tree entry mode 100644 (never 120000 or 160000).
- [ ] An **allow-list** of paths, not a deny-list (the old list missed `.pnpmfile.cjs`, `.yarnrc.yml`, `pnpm-workspace.yaml`, `.gitmodules`, `now.json`, `.vercelignore`, `vercel.ts`, `.env*`, and `package.json` `overrides`, `resolutions`, `packageManager` and `git+`/`file:`/URL dependencies).
- [ ] `next.config.*`, postcss and tailwind config match the starter's hash.

**1·8 — the webhook (`src/app/api/webhooks/github/route.ts`, `src/lib/sites/deployment-events.ts`, the drain)**
- [x] The raw body is read under a streaming cap (not only `content-length`) before the HMAC; the length is checked, then `sha256=` hex compared with `timingSafeEqual`.
- [x] Only `X-GitHub-Event: deployment_status`; the route stores through `app_site_event_store` as `frata_studio_cron` (it pins the installation, creator and environment and keys on `deployment_status.id`; the route also pins the `FrrataGit` owner). It never inserts a `webhook_events` row itself (frata_app cannot for `github`).
- [x] Processing runs `app_site_deployment_seen` as `frata_studio_cron` in `after()` and from `/api/cron/drain`; the event ids come from an ids-only list (`app_pending_event_shops('github')` gives the stores; a definer for the ids, or frata_app's own read of its store's rows); `no_deployment` stays retryable for 15 minutes (the definer marks it after).
- [x] The body and the signature are never logged.
- [x] `src/lib/db/studio-cron` is imported by these files only (`check:studio` IMPORTERS already names them).
- As built (2026-12-01; held from production with 0208/0209): `src/lib/sites/webhook.ts` (cap 64 kB, signature, the fields the definer
  reads, ids that JavaScript holds exactly, `FrrataGit` only), the route (503 while `GITHUB_WEBHOOK_SECRET` or the runner's login is unset;
  `ping` and other events 200 and dropped; our code in the answer), `src/lib/sites/deployment-events.ts` (frata_app lists its store's
  pending `github` ids, then `app_site_deployment_seen` per id through `withCronTenant`), the drain's GitHub pass (15 s budget, two stores
  at once). No migration: `app_pending_event_shops(provider)` already takes any provider; proof § 90 gains its `github` check. No GitHub
  look-up of rows still building after 15 minutes: the pilot holds no token that reads deployments, so such a row reads `stale`
  (`state.ts`). Fixture: GitHub's documented shape (`src/lib/sites/__tests__/deployment-status-fixture.ts`), replaced at 1·0.


**1·8b — Vercel webhooks (2026-12-04)**
- Observed: the pilot's preview `dpl_6EoUqhN7CBvY3mYG2pfpScCaJ6iU` was READY but Studio's card stayed on "Building": Vercel no longer creates
  GitHub Deployments for frrata-sites, so no `deployment_status` came (the Fleet App's Recent Deliveries were empty). Vercel for GitHub sends a
  `repository_dispatch` (`vercel.deployment.*`) instead. Vercel's own account webhook was the first choice; frrata-sites' Pro plan is in
  trial, so it cannot be made yet (owner, 2026-12-04).
- Built: `/api/webhooks/github` also takes `X-GitHub-Event: repository_dispatch` (same cap, HMAC, `FrrataGit`), parsed by
  `vercelDispatchDelivery` (the six types acted on) and stored by `app_site_dispatch_store` (drizzle/0212, frata_studio_cron only: the Fleet
  App's installation, `vercel[bot]`, a preview, the OPEN site's repository and its own project; trimmed; keyed
  `dispatch:<type>:<deployment id>`). `app_site_deployment_seen` (replaced, signature and grants unchanged) hands those rows to
  `app_site_dispatch_seen`: pending → building, success/ready → ready with the URL (`app_site_url_ok`), error → `build_error`, failed →
  `build_failure`, canceled → canceled; the row found by `host_deployment_id`, else the commit on its branch. after(), the drain and the gate
  (1·9) are unchanged. Proof § 90b; `src/lib/sites/__tests__/dispatch.int.test.ts`. The Studio plan's 0212–0214 became 0213–0215.
- Owner: the Fleet App gets Contents: Read-only and the "Repository dispatch" event (`docs/setup.md` § Studio's previews). To confirm from
  the first real dispatch: the sender login, the preview's `environment` value, the URL's form.
**1·8c — the cron asks Vercel (2026-12-04)**
- Observed: after 1·8b the Fleet App's Recent Deliveries still showed no `deployment_status` and no `repository_dispatch`;
  Vercel's account webhooks are not available on the Pro trial. Studio's card stayed on "Building".
- Built: Studio's per-minute cron (`runStudioCron`) polls after its ends: `app_site_builds_waiting` (drizzle/0213, frata_studio_cron
  only; ids and facts of pushed rows with no end, made in the last 30 minutes, of an open site with a project), then for each
  `GET /v6/deployments?projectId&teamId&sha` (`src/lib/sites/vercel-builds.ts`, `FRRATA_SITES_VERCEL_TOKEN`), the newest preview of
  that sha on that branch, recorded by `app_site_build_polled` in the row's own store (0212's rules: only null timestamps, the
  first end wins, the URL only if `app_site_url_ok`). The stores that went ready are gated (`checkReadyPreviews`) at the end of
  the run. The webhook path is unchanged. Proof § 90c; `src/lib/sites/__tests__/build-poll.int.test.ts`. The Studio plan's
  0213–0215 became 0214–0216.
- Owner: the token (`docs/setup.md` § Studio's previews: the cron asks Vercel).
**1·9 — the gate (`src/lib/sites/gate.ts`)**
- [x] The bypass header goes only to an exact `<project>-<hash>-<slug>.vercel.app` host of the row (`app_site_url_ok`'s rule), with `redirect: 'manual'`.
- [x] `app_site_checks` runs as `frata_studio_cron`, after `ready` is committed, never inside the drain's events window.
- [x] `checks` are rendered as text only; no HTML parser that runs scripts. (The verdict holds our codes, numbers and validated paths only; 1·10 renders it.)
- [ ] **At 1·0, the echo test (security MED-1, 2026-12-01):** deploy to a frrata-sites preview a page and a route handler that
  echo every request header and `process.env` (names and values) as text; call each with `x-vercel-protection-bypass`
  set, and once with `?x-vercel-protection-bypass=`. Pass: neither the header's value nor the secret appears in what the
  function saw. **The rule:** if the header (or the secret) reaches the function, `FRRATA_SITES_BYPASS_SECRET` is not set
  and previews are checked another way (per-deployment share links, 1b) unless the owner accepts in writing on these
  terms: one Vercel project per site, one unique secret per project (the variable is a map, never one shared value), and
  every secret rotated at go-live. Record the answer here and in `frata-integrations` platform.md.
- [x] `FRRATA_SITES_BYPASS_SECRET` is a per-project map from the start (2026-12-01, V2a·10b): JSON `{"prj_…": "<secret>"}`
  read through `secret()` and `parseBypassSecrets` (`src/domains/sites/gate.ts`), which refuses the whole map when a value is
  shared, short or a key isn't a project id; `app_site_to_check` answers the site's `host_project_id` and the gate sends that
  project's own secret only (none for it: read with no bypass header, owner 2026-12-04, below). Rotated at go-live.
- [x] **Owner decision 2026-12-04, "Link today, own address later":** the echo test was never run, so the secret is not set in
  production and will not be. The owner switches **off** Vercel Authentication (Deployment Protection) for frrata-sites'
  previews: a preview link opens for anyone who has it (a long random URL; a preview reads only what the store's public pages
  show, through a test key). The gate, with no secret for the row's project, reads the same origin with **no** bypass header
  (everything else unchanged: the row's own `previewOrigin` only, `redirect: 'manual'`, the caps and timeouts); before this it
  wrote no verdict and the card stayed on Checking. A 401 or 403 (protection still on) is judged at once as failed, and the
  card says "Home · asks for a sign-in". Studio's frame shows the preview link directly (Studio plan-approve build,
  Deviations). **1b restores protection:** Frrata's own preview address (`frratapreview.online`) comes with protection back on
  and the server-side bypass, before outside partners use Studio. Rule 6 below is suspended for the pilot until then.
- [ ] **At 1·0:** whether Vercel exposes `VERCEL_AUTOMATION_BYPASS_SECRET` to the deployment's own code (unconfirmed). "Automatically expose System Environment Variables" is **off** on frrata-sites; one project per site. Vercel's docs (read 2026-12-01, `frata-integrations` platform.md) call it a system variable "available at both build and runtime", and the bypass API takes an `isEnvVar` flag: the spike reads a deployment's env with both settings off.
- As built (2026-12-01; held from production with 0208/0209): `src/domains/sites/gate.ts` (pure: the host rule, the page reads by regular
  expression, the verdict) and `src/lib/sites/gate.ts` (the fetches, the list, the write). **The row is the request's row** (ADR-0006): a
  ready deployment with no verdict is the work; `app_site_to_check(limit)` (new, 0209, frata_studio_cron only, pinned to gate.ts in
  `check:studio`, § 7d in `check:tenant`, proof § 90) lists ids and the kept URL of open sites in the `sites` team, ready within a day, one
  store's when a store is set, every store's when not. Run in the GitHub webhook's after() once `app_site_deployment_seen` answers `seen`
  (that store, its transaction closed) and by `/api/cron/drain` after its events window, beside the sweeps, one preview a run, awaited
  before the outbox. Host: `site-<first 8 of the site id>-…-<slug>.vercel.app` only (the project is the site's, the slug
  `SITES_TEAM_SLUG`, pinned to `app_sites_team_slug()`); every request is re-checked against that origin before the header is set.
  Checks (the plan's list): home, the first product and collection linked from home, and `/robots.txt` answer 200 (HTML for the pages);
  no `<script src>` from another origin; the product page's own scripts ≤ 120 kB gzipped (all read, ≤ 30); no merchant-cost field
  (`scripts/cost-sentinels.mjs`'s list, pinned) and no storefront-key shape in any page or script; Q9 (pilot): `noindex` meta on each
  page and `Disallow: /` for every agent. No collection linked from home is noted (`skipped`), not failed. A preview that did not answer
  at all is asked again for 30 minutes after `ready`, then judged; any answer (a 401 from a refused bypass, a redirect) is judged at
  once. The secret is **`FRRATA_SITES_BYPASS_SECRET`** (secret(), Production only, Sensitive; `check:studio` names it in env.ts and
  gate.ts only), a map of one secret per Vercel project (V2a·10b, above); unset (production, owner 2026-12-04), the preview is read
  with no bypass header and judged; a 401 or 403 is a failed verdict. Tests run on an in-memory fake protected host (`src/lib/sites/__tests__/preview-fake.ts`);
  no e2e fake server, since the host rule admits only `*.vercel.app` over https.

**1·10 — the card**
- [x] "Open preview" opens only the site's own preview origin (`previewLink(url, siteId)` is the gate's `previewOrigin`:
  `site-<8>-…-<slug>.vercel.app`, one slug, `src/domains/sites/team.ts`); never the automation secret in a browser.

**Go-live (the hand step)**
- [ ] The promote rebuilds with the **Production** environment: the checks ran on a different build, so the promoted build is fetched and checked again before the alias is shared.
- [ ] The bypass secret stays Production-only and Sensitive in `frata` (S1).
- [ ] 0208 and 0209 are applied in one release step, after both placeholders are replaced.
### 1·10 as built (2026-12-01; V2a·10b, the same day, after the parity, design, words and security reviews)
- **The bar draws what the mockup's `.cbar` draws:** the "Preview · v7" tag, the open icon, and a grey "Building" chip (no
  time) while a build is queued or running. Nothing else: a build that failed, went quiet or was cancelled is the chat's
  stop card above the frame ("We couldn’t build the preview." / "The build hasn’t finished." / "The build stopped before it
  finished.", "Your last preview is still up." only when one is, and "Build again", never for a Builder). At 390 the bar is
  one row that scrolls sideways, as drawn. The newest ready preview stays shown while a newer build runs or fails.
- **Version numbers are derived, never stored:** a build's number is its place among the site's builds by `created_at`
  (`row_number()` in `sitePreviewWith`, over every row before the limit); the tag and its Versions row read the same
  number. Versions rows read "v7 · <time>" with "Preview" on the shown one, "Building", "Build failed", "Taking too long"
  or "Build cancelled" on the others.
- **Checks render the gate's verdict as one row per check** ("Checks on v7", "N to fix"; the Checks tab's count and the
  rail's note through `inspector.toFix`): pages open, links, phone speed (the first-load kB), scripts from this site only,
  no cost fields, no store keys, hidden from search. Failures first.
- **What of the verdict reaches the browser (recorded per the security review's 1·10 line):** the server reads the shown
  row's `checks` (the app's login only), parses it against a closed schema (`checkRows`, `src/domains/sites/preview.ts`:
  `v: 1`, our check ids and pages, booleans, an HTTP status, kB and counts in range; anything else and no rows are drawn),
  and sends rows of OUR words and those numbers. Never a code, the verdict's `path` (a product handle is the site's text)
  or any byte of the site. A Builder's grant has no `checks` (proof § 90): a Builder's Checks says only "Passed" or "To fix".
  e2e `site-preview` asserts the poll's answer and the page carry no code, path or seeded handle.
- **Status changes are said:** queued or building ("Building the preview"), ready ("Preview ready"), failed, stale or
  cancelled (the stop card's title) through the shell's one polite region (`notice`), never on the first paint.
- Derived on the server (`src/domains/sites/preview.ts`, `studioSite` in `with-studio.ts`), read through `sitePreview`
  or, for a Builder, `builderSitePreview`. The card rides the chat's own poll (`/partner/studio/rows` also answers `site`),
  while a turn runs or a build is queued or building; no new route or channel. The client imports `preview.ts`'s types
  only (the check lists must never reach a browser chunk).
- **The link** is the site's own preview origin (`previewLink(url, siteId)` = the gate's `previewOrigin`; the slug is
  `SITES_TEAM_SLUG` in `src/domains/sites/team.ts`, the one constant, pinned to `app_sites_team_slug()`, read by the e2e
  flows; **CONFIRM AT 1·0**), no port, no sign-in, no path; anything else draws no link. `target="_blank" rel="noopener noreferrer"`.
- Words are in `src/domains/studio/preview-words.ts` (its own file: a page's first load takes a module's unused object).

### Deviations from the workbench mockup in 1·10 (owner seen: yes, accepted 2026-12-02)
| Drawn in the mockup (2026-11-22, screen 1) | What 1·10 does | Reason |
|---|---|---|
| Versions: "Restore v6" on older versions; the Compare segment (v7 / v8 / Side by side) | **Not built** | Phase 2: `app_site_preview_set` (choosing the shown version) is not approved yet; nothing to restore to or compare with |
| Code tab: files, "Changes in v8", the command, "Hand branch to the agent" | **Empty** (the approved state 8) | No phase builds it yet: reading the repository for a person is not scheduled; it needs its own phase |
| The preview framed in the canvas, with Page, State and Width selectors | **"Open preview in a new tab"** beside the Store preview frame; no selectors | v3a-runtime's owner-approved row (`docs/plans/2026-11-22-v3a-runtime.md`), Q5 (framing and share links move to 1b) and the bypass rule (the secret never reaches a browser, so a protected preview can't be framed) |
| No state for a build that failed, went quiet or was cancelled | **The chat's stop card** above the frame: what happened, "Your last preview is still up." when one is, "Build again" (never a Builder) | the mockup draws no such state; the stop card is the approved pattern for a request that did not finish |
| Versions rows "v7 · Warmer hero"; check rows with a file and line ("components/hero.tsx:14") and "Fix with the agent" | **"v7 · <time>"**; check rows with our words and numbers, no file:line, no Fix button | no source yet: a build carries no description, and the gate's verdict holds no file or line |
| — | A grey "Not set up yet" chip in the bar while the store's site has no repository; **a Builder never sees it** (their read can't know it) | a state the mockup doesn't draw; for a Builder intended (the card stays blank) |

### Accounts and ids (ids only; nothing secret)
- **Frrata session** App: App ID 5899215, Client ID `Iv23liveTAm2Or8gyF2E`, installation 185265239. Its private key is
  in Vercel project `frata` as **`GITHUB_SESSION_APP_PRIVATE_KEY`** (Production only, Sensitive; added 2026-12-01), read
  through `secret()`.
- **Frrata fleet** App: App ID 5899250, Client ID `Iv23li2GahJoDiLdC5F4`, installation 185265402; deployments read, its
  webhook on `deployment_status` only to `https://frata.vercel.app/api/webhooks/github` (Q8; 404 until 1·8 ships); no
  private key (by design until 1b). Its webhook secret goes only into the secure form.

### Owner decisions folded in (Q1–Q9, 2026-12-01)
Q2 the repository and project ids are registered once by hand through `app_site_register` in Supabase's SQL editor with
the staff id, audited (as `app_admin_credit_lot`), no new Admin screen; Q3 previews use a test key, the `preview` kind
moves to 1b; Q4 `frata` may hold frrata-sites' Protection Bypass for Automation secret, server only, through
`secret()` (security rule 7 gains it); Q5 share links and the Safari frame spike move to 1b; Q6 credits topped up
through `app_admin_credit_lot`; Q7 the starter seeded at a pinned SHA before the ruleset; Q8 the webhook URL above;
Q9 the test site blocks search engines (`app/robots.ts` disallow all, `noindex`) before it is promoted.

### Deviations (owner seen: yes, 2026-12-01, in the launch note's checklist and Q1–Q9)
| Drawn in this plan | What the pilot does | Reason |
|---|---|---|
| Production builds off until phase 3; live through `site_selections` | **Hand go-live:** the owner puts a Test key (Production only, Sensitive) in the site's frrata-sites project and promotes one checked preview; the public alias is `site-<8>.vercel.app`; `main` untouched; the store stays unopened | the owner's goal: one test store's website live now |
| A `live` row in `site_selections` for what is live | **No live row** is written; phase 3 owns it. The promoted deployment id, date and key's end date go in `docs/setup-studio-hosting.md` § 9 | one hand-promoted pilot; no code path serves it |
| 1·4 a `preview` key kind minted by Admin | **Cut:** a test key from Settings › Website, Preview env only, rotated by day 30 | no code; the kind comes with the fleet |
| `app_site_register` reached through an Admin action | **SQL editor, once**, with the staff id, audited (the `app_admin_credit_lot` precedent) | no new Admin screen for one site; the action comes with V2a·10 |
| Security rule 7: frata holds the session App key and the Fleet App webhook secret only | frata also holds frrata-sites' **Protection Bypass for Automation** secrets, one per site's project (a JSON map, never one shared value; Sensitive, server only, `secret()`), set only if spike 1·0's echo test passes, rotated at go-live | the gate (1·9) fetches protected previews; each project's secret opens that project's deployments only |

## Phase 1b · The fleet, when a second and third site are near (V2a·3–5, narrowed)
`frrata-fleet`, a small project in `frrata-sites`, its own repository outside `FrrataGit` (S8): the only holder of a
`frrata-sites` team token and of the Fleet App's private key (made then, not before); the preflight refuses a token
whose team id is a `console` row of `host_teams`; **`frata` never holds a `frrata-sites` token**. It makes repositories
and projects as 1·3, sets keys (V2a·4), makes per-deployment share links, attaches `<deployment>.frratapreview.online`,
deletes previews never live after 30 days. Frrata's app reaches it only through outbox kinds `site.create`, `site.key`,
`site.share` and hears back through `/api/webhooks/fleet` (V2a·3); routing stays out (ADR-0019 point 2).
**Size:** medium, one lane. **Cost:** inside the same team (a few hundred function calls a month).

## Phase 2 · Versions and rollback of previews
Every ready deployment is a version (rows exist). Versions lists 20 a page on the `(…, created_at desc, id desc)` keyset,
`checks_passed` only. "Go back to this one" is `app_site_preview_set`, a new `site_selections` row; a newer ready build
selects itself. Kept: the last 10 ready previews and anything ever live; the repository keeps every commit, so a restore
of an older SHA is a new deployment with `cause = 'rollback'`. **Tests:** pointer rules' parity test; proof § 90 gains
the selection definer; e2e `site-preview` gains back and forward. **Size:** small to medium, one lane. **Cost:** as phase
1 (kept deployments not billed separately: unverified, checked before the phase).

## Phase 3 · Publish (outline only; waits on P3 and P5)
Publish selects one checked version as `live` and the store's address serves it through Frrata's app (ADR-0019). It
needs P3 for any store with real shoppers; P5 (routing, `secure.` records, `frrata.online`, P4b); V2a·6's full gate (source
and output, the one-address list) as the publish checks; V2a·8's screens and mockup; the public key in Production;
production builds turned on; the fleet's promote and rollback; Admin › Sites' kill switch. **Cost:** live traffic,
priced only on 30 days of the pilot's measurement (decision 18). ADR-0017's guess restated at ₹103.40: Launch ≈ ₹345,
Growth ≈ ₹3,451, Scale ≈ ₹11,473 a site a month. **Size:** large, two lanes. Question (e) is ruled before it.

## Costs (a month; ex GST; list × ₹103.40 loaded; `frata-unit-economics` § The dollar rate)
Assumptions, each named and to recheck before buying (the Vercel figures were read 2026-07 to 09, past the 90-day rule;
GitHub's has no date; the `.online` price is not in the repo): Vercel Pro $20 a seat **with $20 of usage included**
(`docs/setup.md:251`); GitHub Team about $4 a member; one person holds both seats; a preview build 2 minutes at $0.014
(unmeasured: spike 9); 60 builds a site a month; preview traffic inside the included usage; the preview domain ₹89 a
month (a ceiling borrowed from a `.com`; buy one year, not three, since it is attached only in 1b); while
`STUDIO_OPEN=staff` no partner pays credits, so the agent's turns are Frrata's cash, capped by the `studio-eval` limit.
| Line | 1 site | 3 sites | 10 sites |
|---|---|---|---|
| Vercel Pro seat $20 | ₹2,068 | ₹2,068 | ₹2,068 |
| GitHub Team, one member, $4 | ₹414 | ₹414 | ₹414 |
| Preview domain, amortised | ₹89 | ₹89 | ₹89 |
| Preview builds (60 × $0.028 a site, inside the $20 included) | ₹0 | ₹0 | ₹0 |
| **Phase 1 infrastructure** | **₹2,570** | **₹2,570** | **₹2,570** |
| Builds at the 20-a-day cap instead ($16.80 a site, past the included $20) | ₹0 | +₹3,143 | +₹15,303 |
| Agent turns Frrata pays while staff-only (ceiling: `studio-eval` $100) | up to ₹10,340 | up to ₹10,340 | up to ₹10,340 |
| Each extra person with Vercel and GitHub seats | +₹2,482 | +₹2,482 | +₹2,482 |
At ₹94 base the infrastructure line is ₹2,503. GST is reclaimed, but about ₹463 a month is paid out first. If Advanced
Deployment Protection is needed for share links, it is a paid add-on: checked in 1·0. One 8-page Opus site is ₹1,548
loaded (on Haiku, much less), so the $100 ceiling is about six sites a month on Opus.
**Once partners pay:** a preview outside a turn is 1 credit (₹20 sold, ₹6.33 of cost); a build at list is ₹2.90 (2.2×
cover), and ₹0 at the margin while inside the included $20.

### Kill lines
- **A build:** measured on the invoice (not minutes × list) above ₹6.33 a build for two weeks → the build credit is
  repriced before the next partner.
- **Fixed cost:** 90 days after phase 1 ships with fewer than three partners' sites built → cancel the Team and Pro
  seats (₹2,482 a month saved; the domain is prepaid).
- **Pilot turns:** Frrata-paid turns reach the workspace limit two months running → Studio waits for credits (V3b)
  before more pilot sites.
- **Phase 3:** ADR-0017 rule 11 read whole: a plan's median hosted site above a third of that plan's hosting line **plus
  the overage it paid**, with fixed fees shared equally per hosted shop. With ₹2,570 of fixed fees, Launch's third (₹167
  of a proposed ₹500) is crossed at zero traffic until **16 hosted shops**; the hosting lines are still only proposed
  (ADR-0017 owner decision 4) and the rule was written on Cloudflare's numbers. The owner prices hosting on measurement
  before phase 3.

## Design review (frata-planning § 3)
- **UI/UX:** no new screen; the preview card and "Open preview" are V3b's approved card; states: requested, building,
  ready, failed (in our words, from `failed_code`), canceled, stale, checks failed.
- **Tenancy:** § Phase 0; § Security rules 1–2.
- **Modularity:** state in `src/domains/sites`; reads in `src/lib/queries/sites.ts`; writers in `src/lib/sites/` (PLATFORM_SCOPE
  entry with its reason for the webhook processing only); the GitHub client in one module.
- **SSOT:** a deployment's state from timestamps; the shown preview from `site_selections`; the repository name from
  the site id; the build key's facts stay in `storefront_keys`.
- **YAGNI:** no fleet, Admin › Sites, placements or frame in phase 1 (each with its phase above).
- **KISS:** Vercel's GitHub link builds; Frrata pushes; GitHub reports. Three tables and a selection table.
- **Scalability:** about 72k deployment rows a year at 100 sites; 6,000 webhook events a day at 10× (20 builds × 3
  statuses × 100 sites); the gate about 2,000 runs a day, each outside a transaction.
- **Performance:** each read on the index above, under 1 ms at that size (EXPLAIN asserted on a 10k seed); no `checks` in
  lists (a 64 kB jsonb × 20 rows is 1.3 MB); every outward call after `ctx.reads` returns, never inside `ctx.write`.
- **Reliability:** every GitHub and gate call through `fetchWithTimeout`; the push through the outbox (a retry pushes the
  same commit: safe); GitHub does not redeliver a failed delivery, so the drain looks up rows still building after 15
  minutes; the merchant reads "Preview could not be built" with a retry.
- **Security:** § Security rules; the webhook (1·8); the gate's fetch pinned (1·9); merchant content never rendered by
  the console (the preview opens in a tab on Vercel's host).
- **Motion and visuals:** n/a, no new screen.
- **Unit economics:** § Costs (reviewed).
- **Storefront API:** no change to what it answers; one new key kind (1·4): `api-contract-reviewer` on that diff.
- **Blast radius:** `app_pending_event_shops` gains a provider (shared with Razorpay, WhatsApp, Mux: their e2e flows
  rerun); `check:tenant` § 7b and `check:studio` gain entries; `HostingPort` swaps the stand-in (V3a's tests rerun).

## Security and tenancy rules that bind every phase
1. One merchant never sees another's: every site row carries `tenant_id` under `tenant_rows`; the repository and project
   ids are unique, so each belongs to one store; the webhook's definer takes the store from the site row.
2. A site's repository, deployment and keys belong to one store: one repository, one project, one preview key a store;
   tokens minted for that repository only.
3. No host token in `frata`: phases 1–2 make none; 1b's lives only in the fleet's project; `frata` never holds a
   `frrata-sites` token; the preflight refuses a console-team token.
4. The agent's key is per session; repository tokens are per use, ≤ 1 hour; the sandbox never holds a write token.
5. No cost field reaches a site: the preview key reads public data and drafts (ADR-0018).
6. Previews are never on a brand's domain, never indexed, always protected; the automation bypass never leaves the server.
   (Pilot exception, owner 2026-12-04: frrata-sites' previews run with protection off, an unguessable link only, until 1b's
   own preview address turns it back on with the server-side bypass; § 1·9.)
7. What frata holds: the session App's private key (contents on site repositories, never `main`), the Fleet App's
   webhook secret (statuses only). Neither can deploy, change a firewall or repoint a host. Each through `secret()`.

## Narrows (what this plan leaves out of V2a·1 and where it comes back)
| V2a·1 item (studio-build plan:402) | Comes back in |
|---|---|
| kit and policy versions on a deployment | 1b (nullable columns, the fleet's patch waves) |
| approval, the declaration's id, `site_field_declarations` | phase 3 (publish, V2a·7 placements) |
| `live_from`, `rolled_back_at` | replaced by `site_selections` (`kind = 'live'`), phase 3 |

## Owner steps (names and ids only; never a key, private key or password in chat)
| When | Step | Send back |
|---|---|---|
| Before phase 0 | The console team's id (`team_…`, Vercel › Settings › General of `premabnrj-dots-projects`) | the id |
| Before phase 1 | `FrrataGit` on **GitHub Team**, 2FA required, Actions off (`docs/setup-studio-hosting.md` § 1) | URL and plan |
| Before phase 1 | The **session App** (contents read and write only). The **Fleet App** with deployments read and its webhook on `deployment_status` only, **no private key yet** (security M4; § 2 of the set-up guide to be corrected); both "only on this account" | names, App IDs, Client IDs; the session App's key through the secure form |
| Before phase 1 | **`frrata-sites`**, Pro, Standard Protection, spend management on, Vercel's GitHub link on chosen repositories only; **no token** | slug and team id |
| Before phase 1 | **`frratapreview.online`**, one year | registrar and expiry |
| Before phase 1 | Which partner and which store are the pilot; a yes to Frrata paying pilot turns up to the `studio-eval` limit | names; yes or no |
| Before phase 1b | Yes to the fleet's repository outside `FrrataGit`, its token in `frrata-sites`, the Fleet App's key there | yes / no |
| Before phase 3 | Rule (e); hosting lines (ADR-0017 decision 4) on 30 days of measurement | the rulings |

## Open questions, each with a recommendation
| # | Question | Recommendation |
|---|---|---|
| (e) | A routing token in the `frata` team (P5·4 versus S22) | **Option C** (security review): Frrata's app passes the site's paths itself (ADR-0019), a rewrite from the `sites` row to the selected live deployment, so no new token is needed; B helps only if the routing project sits in a team `frata` holds no token for; A widens accepted-findings row 1 and reopens it. Not needed in phases 1–2. The owner rules after `security-reviewer` reads P5·1 |
| f | Fleet first (V2a·5) or Vercel's GitHub link first | **GitHub link first** for one site; the fleet at the second or third |
| g | The site in Studio's pane or a new tab | **A new tab** until spike 8 passes in Safari |
| h | How a partner opens a protected preview with no token | **Spike 15 decides:** a share link made by hand per deployment, or partner seats (+₹2,068 each, priced above), or the thin fleet slice (share links only) brought into phase 1. Never the project's automation secret in a browser |
| i | One site in the console's team for the pilot | **None**; the hand-built pilot keeps its project until V2a·11 |
| j | `checks` as jsonb or a table | **Capped jsonb**, written by one definer; code reads `checks_passed` |
| k | Who may press build in phase 1 | the bound partner person in Studio only; owners see the state |
| l | One preview key a project or one a deployment (ADR-0018) | **One a project** for the pilot (no token to set one per deployment), 30-day rotation; per deployment with the fleet |

## Practices recorded in skills
When phase 0 lands, `frata-architecture` § Shop websites as code gains: sites are written only by definers; deployment
state from timestamps; the shown version from `site_selections`; the console team is a `host_teams` row; Frrata's server
is the only writer of a site repository.

## Repetitive work → agents and scripts
| Chore | Script or agent |
|---|---|
| Proving a preview is built and checked after a change | e2e `site-preview` on fakes |
| Checking a push against the path policy | the `site.build` sender's own check, unit-tested |

## Build C (phase 0) — held, 2026-11-24
Not built. The architecture review found the drawn shape not certain (a pointer column replaced by `site_selections`; the
deployment's identity; the definers' callers; the check writer), and two answers it rests on come only from the accounts:
what a real `deployment_status` carries (GitHub's deployment id, Vercel's `dpl_` id, size) and what spike 15 says about
share links. The console team's id is also needed for the `host_teams` seed. Build it as task 1·1 once those three are in;
migration number the next free one then (main is at 0175 today). The tenancy proof was run on main's migrations on a fresh
Postgres 16 on 2026-11-24: "all checks passed (through § 104)"; § 90 stays free for it.
