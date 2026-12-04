# Studio's agent as built (V3a) — the advance, the screen, Send and the cron

Read with `SKILL.md` § Studio's agent (the rules) and `docs/plans/2026-11-22-v3a-runtime.md` (the plan as built).

- **Tools propose, a person applies:** tokens and logos are checked with saveBrand's own rules before a card shows them
  and stored as `studio_proposals` (one per call); Apply runs the console's save as the person. No tool publishes, hands
  over, opens a store, touches a domain or a key, or reads stock, orders, shoppers, costs or members.
- **The advance** (`advance.ts`): a 90 s lease a session, events read by cursor (ids stored once; an idle before this
  turn's `user.message` is the last turn's), calls accepted only inside the turn's window, a round answered in ONE send
  with results kept until it succeeds, then the turn closed ended, paused or failed and the measured list cost settled.
  No transaction is held across a runtime call.
- **The screen** (`/partner/studio`, V3a R7): `requireStudio()` or state 1. The chat reads `studioChat`
  (`src/lib/queries/studio.ts`, under withStudio, the person's own latest session, keyset on `seq`) through the rows route,
  whose `after()` runs `pollAdvance` on the person's own open turn (no id from the request; cross-site refused).
  Apply (`src/lib/studio/apply.ts`) runs `saveBrand` with the version the person holds; a card reads Applied only when the
  change went live. On an open store (V3b K1) the save waits as the store's one waiting change, the same as a partner's
  own Brand save: the card records its id (`studio_proposals.brand_proposal_id`) and reads Sent to the owner, then that
  change's decision from `brand_proposals` (`cardState`): Approved, Declined by the owner, Replaced by a newer change.
  Only the owner or a Manager decides it (`decideBrand`); the agent never can. The preview pane frames `/console/studio-preview`: the store alone, never the console (owner 2026-11-23).
- **Send and the cron**: `src/lib/studio/sessions.ts` (send, start with the site repository mounted when the store has a
  registered site, else Starter 0's file; the mount's token rotated on every later Send; Stop, the poll's advance;
  imported by the Studio actions and rows route only) and `src/lib/studio/cron.ts` (end, clean, delete from `app_studio_due`'s ids, no bind;
  imported by the cron route only). With Studio unconfigured the cron still ends open sessions as `switch` and revokes
  their keys. A run does the ends first, the advances four at once, then clean-ups and deletes, each kind starting only
  with room for its longest step; an end holds the turn's reserve, and its final cost settles once the runtime has stopped
  (`app_studio_settle_ended`: Stop after its interrupt, bound and uncapped; the clean-up after archive, capped at the
  reserve; `measure.ts` is the one settle delta). A fresh start checks `agentMatches()` first. Migrations 0166–0167.
  The cron runs as its own login, `frata_studio_cron` (`src/lib/db/studio-cron.ts`, V3b K6, 0186): the ids-only lists and
  the unbound ends and settles (`app_studio_end_unbound`, `app_studio_settle_ended_unbound`) are its alone; the app's
  login ends or settles only the bound person's own session. Without `DATABASE_URL_STUDIO_CRON` Studio is not configured.
- **The door for partners (V3b K6, 0185–0186)**: `STUDIO_OPEN` is `off`, `staff` or `partners`; `partners` needs
  `STUDIO_ANTHROPIC_WORKSPACE=studio` and the runner's login, and the database's own switch (`platform_switches`
  `studio_partners`). Then an owner or an assigned Lead who is not staff binds on their live partner step-up (never on
  passkeys-off alone); staff as before. The bind refuses a Supabase session not live in `auth.sessions`; a store's partner
  row names a membership of the same person (composite key). The poll reads the person from verified claims
  (`withClaimsOnly`) and advances the turn its one bind read; Anthropic event reads are 100 every 10 s across Frrata.
  A partner's Builder (V3b K7, 0189) is admitted on an assigned store through `requireCapability('studio.use')`: every
  Studio read and write as `frata_builder` (`withStudioActor`, the one read-write Builder transaction; named columns of
  their OWN sessions; writes only by definers), cards read-only, the session key minted as the partner. A Builder's
  `StudioOk.tenantId` reaches the app's login only in Studio's sessions and door (check:capabilities).
- **Credits (V3b K3, 0177)**: Send reserves the turn's ceiling in credits as the person (`reserveCredits`; $0.50 at the
  day's rate × 1.10, 9 credits at ₹94.20; from 4 up it takes what is left, K5, and the turn's ceiling is what those buy),
  then opens the turn holding the use (`app_studio_open_turn` refuses `no_credits` without the bound person's own turn use,
  or with a ceiling above what it buys; 0183). `app_studio_settle`, which every end already passes,
  settles the use with the raw measured cost (charged at most the reserve) for an end, a pause, a Stop, a store switch or a
  person removed, and gives every credit back for a failure of ours ('frrata') or an expiry ('timeout'). One lock order:
  the spend rows, then the credit use. The credits run's stale sweep never takes a use whose turn is still running, and
  settles one on an ended session from the runtime's cost (`cron.ts` settleEnded) before returning anything whole.

## The site repository (V2a 1·6, 1·7; plan docs/plans/2026-11-24-v2a-builds-and-previews.md)

- a store with a registered open site starts each session with
  `FrrataGit/site-<8>` mounted read-only at a commit: the session's own branch, else the site's newest good commit (a new
  chat continues the website, owner 2026-12-04; `siteMountWith`), else main (`src/lib/studio/mount.ts`: a read token for that one repository,
  its instruction files equal to kit/starter's, rotated each Send). The agent cannot push; it writes
  `/mnt/session/outputs/site.tar.gz` and calls `preview_build`, the one caller of `app_site_create` / `app_site_request`,
  which writes the request and its outbox `site.build` row in one bound write. The sender (`src/lib/sites/build-sender.ts`,
  the `github` lane) is Frrata's only pusher: archive capped, regular files only, the path ALLOW-list
  (`src/domains/sites/policy.ts`), Git Data API commit with a fixed date, `app_site_push_result` as frata_studio_cron,
  then the ref (`studio/*`, never forced). The GitHub client is imported by those two files only (`check:studio`).
- **The archive must be newer than the site's last build request** (Studio pilot 2026-12-04: outputs list ~5 s late).
  `preview_build` looks up to ~8 s (`ARCHIVE_LOOKS`), then refuses; the sender (`previousAt` from its own store's rows)
  retries until `ARCHIVE_WAIT_MS` (90 s), then `no_archive`. A first preview with no changes and no branch yet makes
  `studio/<session>` at main's head, recorded as pushed with that SHA. The card and the agent say why a build stopped
  (`stopReason`, `src/domains/sites/preview.ts`).
- **How a pushed row learns its build (V2a 1·8–1·8c)**: three doors fill the same timestamps (only null ones, the first end
  wins, the URL only if `app_site_url_ok`): GitHub's `deployment_status` and Vercel's `repository_dispatch` through
  `/api/webhooks/github` (0209, 0212; neither reached the Fleet App on 2026-12-04), and **the poll** (0213), the one that
  works today: `runStudioCron` runs `pollPreviewBuilds` (`src/lib/sites/build-poll.ts`, imported by cron.ts only) after its
  ends, held to 12 s: `app_site_builds_waiting(20)` as frata_studio_cron (ids and facts across stores), then per row Vercel's
  `/v6/deployments` (`src/lib/sites/vercel-builds.ts`, the one reader of `FRRATA_SITES_VERCEL_TOKEN`; no transaction across
  it), then `app_site_build_polled` in `withCronTenant` (row locked and re-checked in its store). Stores that went ready get
  `checkReadyPreviews({ tenantId, limit: 1, deadline })` at the end of the run, so the gate never takes the advances' minute
  (the drain's gate catches the rest). Token unset: nothing polled.
- Tests use `e2e/fakes/anthropic.mjs` and `e2e/fakes/github.mjs`, never the live APIs (moved here from SKILL.md § Studio's agent for its line cap).
