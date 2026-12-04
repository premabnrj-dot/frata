# Studio: launching the first test store (2026-12-01)
For the owner and the orchestrator · Goal (owner, 2026-12-01): Studio up and working, one test store's website built in
it. Anything that does not stop that waits. Read from `main` and production on 2026-12-01.

## Where Studio stands
- **Live today, staff only.** Studio opens for Frrata staff on a store they are a partner of. It changes a store's brand
  (colours, fonts, logo). The runner works (no error since 2026-11-29 04:10 UTC).
- **It cannot make a website yet.** The code a session writes is thrown away when the session ends, and its preview tool
  answers "not available". Nothing keeps the code or builds it.
- **What closes that gap:** V2a phases 0 and 1 (`docs/plans/2026-11-24-v2a-builds-and-previews.md`): the site's code
  kept in its own repository, each turn's change pushed there, a preview built on Vercel, the preview shown in Studio.
  The plan is written and reviewed (architecture, security, tenancy, speed, unit economics, all folded in). It waits for
  your approval and four accounts.

## The launch, in four steps
1. **You:** the approval and four accounts (the checklist below). About an hour, mostly waiting on pages.
2. **Build, one lane (Opus):** spike 1·0 (the accounts work end to end), phase 0 (the site tables and their tenancy
   proof), phase 1 pilot cut (repository, push at turn end, preview build, the preview in Studio, the agent's
   `preview_build` tool switched on). Reviewed task by task, then released to `main`.
3. **Go live by hand, once:** the test store stays unopened; its website is served from its own Vercel address with a
   test key (lasts 30 days). This turns one site's production build on by hand, which V2a keeps off until phase 3, so
   it is a deviation you approve (item 1 below).
4. **You try it:** open Studio on the test store, ask for a home page, see the preview, then the live address.

## Not now (none of it stops the test store)
- **Opening Studio to outside partners:** the `studio` Anthropic workspace and key, passkeys back on, the passkey replay
  test, the three pen-test lows (L-2 credit overshoot, L-3 a turn outliving sign-out, L-4 key revoked by the cron), the
  `studio_partners` switch. All come before the first non-staff partner, not before this test.
- **Publish, versions, rollback, domains:** V2a phases 1b–3, studio-core S2–S7b, `frratapreview.online`, `frrata.online`,
  the domains plan's seven questions.
- **Policies and checkout (S5a·7–14), theme retirement close (S7a·12, ·19), categories (C1d, C2a, C2b, C3).** Paused.
  S5a·0–6 and S7a·0–18 are finished and reviewed; they ride along with the first Studio release (one merge of `main`;
  migration 0192_checkout_slots became 0203, then 0207 after main's 0203–0206 (release 2026-12-03); already applied in production).

## Owner decisions, 2026-12-01
- Approved: V2a phases 0 and 1 (pilot cut) for one staff-run test store, and turning that one site's production build
  on by hand.
- Test store: House of Ayuda, slug `testing` (id 7e13d8c4-…, unopened). Frrata pays its agent turns, up to $100 a month.

## Owner decisions, 2026-12-04
- The plan, approve, build mockup (`docs/mockups/2026-12-04-studio-plan-approve.html`) approved after the stress test,
  with calls 1, 3–10 as recommended and call 2 rejected (credits stay on the plan card). Next: its plan, then build.
- Studio's commits are signed by the owner's GitHub account (`STUDIO_COMMIT_AUTHOR`) until Frrata starts builds itself:
  the sites team's Vercel builds only commits by a team member.
- A new Studio chat continues from the website's newest good commit, not the starter.

## Your checklist
**Decide now**
1. Approve V2a phases 0 and 1 (pilot cut: no fleet, no preview domain), for one staff-run test store, and turning on
   that one site's production build by hand. Recommended: yes.
2. Name the test store: one of the two stores you are a partner of. And yes or no to Frrata paying its agent turns, up
   to $100 a month. Recommended: yes.

**Accounts (names and ids only in chat; the private key goes in the secure form)**
3. FrrataGit on GitHub Team: github.com/FrrataGit › Settings › Billing and plans. About $4 a member a month. Send:
   "Team, 1 member".
4. Session App private key: FrrataGit › Settings › Developer settings › GitHub Apps › Frrata session (App ID 5899215) ›
   Generate a private key. The `.pem` goes only into the secure form. Send: its Client ID.
5. Fleet App: same screen, Frrata fleet (App ID 5899250): Deployments read only; webhook on, `deployment_status` only; no
   private key. Send: its Client ID and "done".
6. Vercel team `frrata-sites`: vercel.com › team switcher › Create Team › Pro. Settings › Deployment Protection ›
   Standard Protection on; spend management on. Accept the connector's access request; make no token. About $20 a
   month plus use. Send: its slug and team id.

**Keep doing**
7. Type the dollar rate in Admin › Rate by 4 Dec, then at least every 4 days. Without it Studio stops.

**Done**
- Studio's runner login (`DATABASE_URL_STUDIO_CRON`), the Studio agent and its key, `STUDIO_OPEN` for staff.

## Held production step (orchestrator, 2026-12-01)
After `main`'s 0201–0206 are all applied by hand, run once, so production's record matches the renumbered 0207_checkout_slots:
`update drizzle.__drizzle_migrations set created_at = 1796270700008 where hash = '2481effd9ca255ce9f50e04ca26186595c231cd06cf2e67479618a07d4a2f48d' and created_at = 1795959431649;`
Not before: a later created_at would make `drizzle-kit migrate` treat every migration before it (0201–0206) as applied.
