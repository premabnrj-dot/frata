# Your steps for Studio core (2026-11-29)
For the owner · Unblocks `docs/specs/2026-11-29-studio-core.md` · Checked on `main` fc180909

**Never send a password, key, token or private key in chat.** Send names and ids. A secret goes into the orchestrator's
secure form or straight into Vercel (Production, **Sensitive**), per `docs/setup-studio-hosting.md`.

## 1. In short
- **Blocked on you:** the accounts for previews and versions (S1, the critical path), and the domains plan's 7 answers.
- **Not blocked:** C1b, C1d, S5a and S7a start now without you (call 14).
- **Decided, nothing to do:** hosting lines ₹500 / ₹1,500 / ₹4,500 a month (call 11); V2a's answers e–l (call 10).

## 2. Do first (unblocks the critical path, S1)
1. **Put `FrrataGit` on GitHub Team.** github.com/FrrataGit › Settings › Billing and plans. 5 min. About $4 a member a month (undated: check the page). **Send:** "Team, 1 member".
2. **Session App's private key.** FrrataGit › Settings › Developer settings › GitHub Apps › Frrata session (App ID 5899215) › Generate a private key. 5 min, free. The `.pem` goes **only** into the secure form. **Send:** its Client ID.
3. **Fleet App settings.** Same screen, Frrata fleet (App ID 5899250): Deployments **read** only; webhook on, `deployment_status` only; **no private key yet**. 10 min, free. **Send:** its Client ID and "done".
4. **Create the Vercel team `frrata-sites`.** vercel.com › team switcher (top left) › Create Team › Pro. Then Settings › Deployment Protection › Standard Protection on, and spend management on. Accept the connector's access request. **Make no token.** 10 min. $20 a month plus usage (read 2026-07 to 09: check the page). **Send:** slug and team id.
5. **Buy `frratapreview.online`.** 10 min. Price: check the page. You said 3 years; V2a suggests 1. **Send:** registrar and expiry date.
6. **Name the pilot.** Which partner and which store; and yes/no to Frrata paying pilot turns up to $100 a month (about ₹10,340). 2 min. **Send:** two names and yes/no.
7. **Point `frrata.online` at Vercel.** At its registrar, set the nameservers to the two Vercel names the orchestrator sends. 10 min; 3-year price: check the page. Needed for S2; start now. **Send:** registrar, expiry, "nameservers set".
8. **Please confirm the Studio runner's login.** Since K6 shipped, staff Studio stays closed until `DATABASE_URL_STUDIO_CRON` is in Vercel (`docs/setup.md`, Studio's runner login). **Send:** "set" or "not yet".

No need to send the console team id: it is in the repo.

## 3. Decide (the domains plan, `docs/plans/2026-11-24-domains.md`)
1. **How long old addresses keep working.** Recommended: old store links redirect for 12 months; the old API address answers for 12 months and until 30 days with no traffic. Shorter breaks old emails and Google links sooner; longer costs only the renewal.
2. **Flip date.** Recommended: a quiet week with no sale or festival. Every cache starts empty and bags reset.
3. **Does the console move off `frata.vercel.app`?** Recommended: not now; it gets its own plan later. Moving re-registers every passkey and webhook.
4. **Spare names** (`frrata.com`, `frratamail.com`, `ekcode.com`, `frata.in`, `frata.store`). Recommended: tell us which you own and keep them. A dropped name can be bought to pose as you.
5. **Where `frrata.online` is registered**, and can its nameservers go to Vercel? Recommended: yes (step 7). If not, no wildcard certificate; the move waits.
6. **Merchant-side addresses** (Razorpay website field, Search Console, Merchant Center). Recommended: we check from Admin, then ask each merchant. Skipped, a listing may point at an old address.
7. **The routing token.** Recommended: no new token. Frrata's app routes each site itself (V2a option C, which call 10 approved). Please confirm. Other options put a token in the main team that could repoint any store.

## 4. People to brief
- **A CA (before wave 1, C2b).** Read the GST table in `src/domains/tax/rates.ts` (`caSigned: false`) and sign it. Ask about 3304 and 3307: flat 18% there, but talcum, face powder and shaving cream are reported at 5% (unverified, 2026-11-23).
- **A lawyer (before wave 2, C3).** For each wave-2 category (packaged food, supplements, toys and baby, electronics accessories), read its list of declarations and confirm it is complete. Also confirm whether the 2027 e-commerce returns rules apply to a brand's own store.
- **A pen tester (before any partner who is not staff uses Studio).** Scope: Studio's door, agent and tools, partner branches, preview links, Website page actions, storefront and build keys. Findings fixed first.

## 5. Later, not now
- **Before partners use Studio (K6 opening):** the `studio` Anthropic workspace with its own key ($300 spend limit suggested); the pen test; passkeys back on, or your written yes while they're off; then the open switch.
- **Before partners buy credits:** the Razorpay billing webhook in Live mode with its nine events; recurring payments on; Amex, Diners, international cards off (`docs/setup.md`).
- **Phase 1b (2nd–3rd site):** a yes to the fleet's repo outside FrrataGit, and the fleet's token and Fleet App key in `frrata-sites`.
- **Before partners' code goes live:** split `frrata-sites` into three Pro teams.
- **Phase 1:** maybe a yes to paid preview protection or seats (+₹2,068 each); spike 15 decides.
- **Ongoing:** type the dollar rate in Admin › Rate at least every 4 days, or Studio stops.
- **After the domains flip:** the Public Suffix List request from your GitHub account.

## 6. Already done
- FrrataGit created; both Apps made and installed on `spike-fixture`, no keys yet (recorded 2026-11-24).
- `studio-eval` workspace and its key in Vercel (2026-11-23); `DATABASE_URL_BUILDER` (2026-11-22).
- `frrata.shop` held at Hostinger, nameservers at Vercel.
- Please confirm: `frrata-sites` (our connector sees only your main team); whether you hold `frrata.online` yet; the dollar rate typed this week; `spike-fixture`'s first commit.

## 7. What happens after you send each item
- Team, Apps, `frrata-sites`, preview domain, pilot → spike 1·0, then phase 0 and S1 (previews and versions).
- `frrata.online` nameservers + domains answers → the domains move, inside S2 (publish and rollback).
- Runner login → staff Studio works for the pilot.
- CA signs → C2b, wave 1. Lawyer confirms → C3, wave 2.
- Workspace, pen test, passkeys → Studio opens to partners, then S3 (Frrata as house partner).
