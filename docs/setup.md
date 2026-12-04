# Setup — what exists and the steps only the owner can do

Checked 2026-11-06.

## What exists

| Thing | Where |
|---|---|
| Vercel project `frata` | team `premabnrj-dots-projects`, production https://frata.vercel.app, functions `bom1` |
| Supabase project `frata` | ref `szqwveysvbbxpjhjlnwl`, ap-south-1, org "doloslyf-creator's Org" (free plan) |
| Migrations applied | `drizzle/0000`–`0003`, each recorded in `drizzle.__drizzle_migrations` |
| Supabase project `frata-analytics` (A·2, ADR-0013) | ref `frbyvvxxqheigcutlamj`, ap-south-1 (Mumbai), a separate Supabase account, Data API off. Migrations `drizzle-analytics/0000`–`0002` applied by the owner 2026-11-11 (paste), pg_cron jobs `analytics-fold` (*/15) and `analytics-maintain` (:07) active. `frata_app` password: step B. URL in Vercel: step C, at A2·2 |
| Isolation proved on the live database | 2026-11-06, rolled back (`frata-verify` § Live proof); security advisor clean |
| Vercel variables set | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` (publishable key), `NEXT_PUBLIC_CONSOLE_HOST=frata.vercel.app` |

To make room on the free plan, the old ekatan3d project **fpis was paused**
(2026-11-06). Restore it from the Supabase dashboard if anything still needs it;
the free plan then needs another project paused or an upgrade. The free limit is 2 active projects **per user**, counted
across every organisation where the owner is Owner or Admin (Supabase billing docs, 2026-09-17), so a second Frrata
database (analytics A·2) needs Pro or another project paused.

## Owner steps (secrets never pass through an agent)

### 1. Give the app role a password — Supabase → SQL Editor

Generate one locally (hex, so it needs no URL escaping):

```bash
openssl rand -hex 24
```

Then run, with that value:

```sql
alter role frata_app with password '<the hex value>';
```

### 2. `DATABASE_URL` in Vercel

Supabase → **Connect** → **Transaction pooler** (port 6543). Copy the URI and
change the user from `postgres.szqwveysvbbxpjhjlnwl` to
`frata_app.szqwveysvbbxpjhjlnwl`, with the password from step 1:

```
postgresql://frata_app.szqwveysvbbxpjhjlnwl:<password>@<pooler host>:6543/postgres
```

The user part is exactly `frata_app.szqwveysvbbxpjhjlnwl` — replace `postgres`,
do not prefix it. The password must be the **hex** value: base64 contains `/`
and `+`, which break the URL (the app now refuses such a URL with a message
that never includes it — `src/lib/db/url.ts`).

Vercel → frata → Settings → Environment Variables → `DATABASE_URL`,
type **Sensitive**, **Production only** (checked 2026-11-09: it is; a preview build must never reach the
production database — security review S1). Never the `postgres` user: it bypasses every tenant policy.

### 3. Supabase auth URLs — Authentication → URL Configuration

- Site URL: `https://frata.vercel.app`
- Redirect URLs: `https://frata.vercel.app/auth/callback` and
  `https://*-premabnrj-dots-projects.vercel.app/auth/callback` (previews). With the Send Email Hook on, the email's
  button opens `https://$NEXT_PUBLIC_CONSOLE_HOST/auth/confirm` instead, which signs in only when the person presses
  Sign in (T1b); `/auth/callback` serves emails sent without the hook.
- Authentication → Providers → Email: keep **Secure email change** on. Frrata never changes an address, and the hook
  refuses address-change emails (security review M2, 2026-11-15).

### 4. Redeploy

Vercel → Deployments → latest → Redeploy (variables apply to new builds only).

### 5. Your store

Sign in at https://frata.vercel.app/login with your email, then ask an agent to
create your tenant and owner membership (it is a plain insert; no secret).

### 6. Frata Admin (Phase A)

1. SQL Editor: `alter role frata_admin with password '<hex>';` — a NEW hex value
   (`openssl rand -hex 24`), not the frata_app one.
2. Vercel: `ADMIN_DATABASE_URL` = the Transaction pooler URI with user
   `frata_admin.szqwveysvbbxpjhjlnwl` and that password. Type **Sensitive**,
   **Production only** — previews share the database, and this connection reads
   every merchant (ADR-0007).
3. Supabase → Authentication → Sign In / Providers → Email: keep **Confirm email**
   on. Invites are claimed only by confirmed emails.
4. Redeploy. You are already in `platform_staff` as Admin.

### 6a. Builders' login (T1c, ADR-0015; owner 2026-11-15, question 7)

**Deploy order (agents):** apply the two T1c migrations (`*_builders.sql`, `*_builders_access.sql`) FIRST; old code is
safe on them. Before step 2, run the generic block of `scripts/verify/tenancy.sql` § 82 (the `has_*_privilege` sweep,
read-only) through `execute_sql` and paste its result in the release report: Supabase has schemas (`extensions`,
`graphql`, `vault`, `pgbouncer`) a throwaway Postgres doesn't.
1. SQL Editor: `alter role frata_builder with password '<hex>';` — a NEW hex value (`openssl rand -hex 24`).
2. Vercel: `DATABASE_URL_BUILDER` = the Transaction pooler URI with user `frata_builder.szqwveysvbbxpjhjlnwl` and that
   password. Type **Sensitive**, **Production only**. Without it a Builder's pages say "Builder access isn’t set up yet"
   and read nothing.

**Studio's runner login (V3b K6, `drizzle/0186`):** `frata_studio_cron` runs the Studio cron's ids-only lists and its
unbound ends. With 0186: SQL Editor `alter role frata_studio_cron with password '<hex>';` (a NEW value), then Vercel
`DATABASE_URL_STUDIO_CRON` = the Transaction pooler URI with user `frata_studio_cron.szqwveysvbbxpjhjlnwl`, **Sensitive**,
**Production only**. Without it Studio counts as not configured (closed) and the cron lists nothing. Opening Studio to
partners: `docs/plans/2026-11-24-v3b-first.md` § K6, the owner's steps.

### 6b. Staff passkeys — the first time (ADR-0007 amended 2026-11-12; spec `docs/specs/2026-11-12-staff-passkeys.md`)

**Deploy order (agents):** apply `drizzle/0109_staff_passkeys.sql` to production FIRST, in one transaction (it drops
and recreates `app_access_for`), and record its row; THEN push the code to `main`. New code calls
`app_access_for(uuid, uuid, text)`, which exists only after the migration (before it, every signed-in request fails).
Old code calling `app_access_for(uuid)` keeps working through the new function's defaults; in that gap support visits
stop counting and Admin opens without a passkey, so push the code straight after.

From this release Admin, and every support visit into a shop, opens only after a passkey check on that browser. Nobody
has a passkey on the first day, so the owner lets themself in once (about two minutes):

1. Sign in and open Admin. It shows **Add a passkey**. Click **Ask to add a passkey**; a 6-digit code appears. Keep
   that page open (the code is shown once).
2. Supabase → SQL Editor, within 15 minutes: `select app_staff_bootstrap('<your staff email>', '<the 6-digit code>');`
   — it answers "approved for 10 minutes" and writes an audit row. The code makes sure it approves the request on your
   screen, not one someone else made with your sign-in. No app role can call this function; only the SQL Editor.
3. Back in Admin (it refreshes by itself): name the passkey, **Add passkey**, confirm with your fingerprint, face or
   device PIN. Admin opens.
4. Admin › Staff → **Add a passkey** on a second device (your phone), so losing one device never locks you out.
5. Other staff: they open Admin and ask; they read you their code by voice or video; you type it in Admin › Staff →
   **Approve** (your own passkey confirms first). Never approve a code you did not hear from the person.
6. Lost every device, or the only admin: repeat steps 1–3. The same SQL is the break-glass, so keep multi-factor sign-in
   on the Supabase account (anyone who can run SQL there can do this).

Passkeys belong to the console's host (`NEXT_PUBLIC_CONSOLE_HOST`). When the console moves to `app.frrata.com`, everyone
adds passkeys again through steps 1–5.

### Passkeys off, for testing (owner, 2026-11-16; ADR-0007 amendment)
Since 2026-11-23 a master admin turns passkeys off and on in Frrata Admin › Staff, with no end date (`until` null;
`docs/plans/2026-11-23-passkeys-off.md`); the SQL below stays for an operator.
On the owner's word, Frrata's operator runs one of these in the Supabase SQL editor (project `frata`). Off for up to 30
days (owner, 2026-11-16: "extend passkey for 30 days"; was 7, drizzle/0152):
```sql
insert into platform_switches (key, until, set_by, reason) values ('passkeys_off', now() + interval '30 days', 'operator', 'Owner: testing without passkeys')
  on conflict (key) do update set until = excluded.until, set_by = excluded.set_by, reason = excluded.reason, created_at = now();
```
On again at once: `delete from platform_switches where key = 'passkeys_off';`. A trigger writes the audit row
(`platform.passkeys_off` / `platform.passkeys_on`); at most 30 days a time, and it ends by itself at `until`. Adding or
removing a passkey still needs a real one. Afterwards, check `audit_events` for `*.passkey.add` nobody expected.

### Rename day: Frrata (brand spec 2026-11-07)

**Domains (owner, 2026-11-16: "frrata.com will be the public domain. .shop will remain the subdomain, frratamail will
remain the mailing email."):** `frrata.com` is Frrata's public domain (the homepage, `app.frrata.com` for the console
when it moves); store addresses stay `<store>.frrata.shop`; Frrata's mail is sent from the frratamail domain. Any plan
that proposes another domain is re-checked against this. Re-checked 2026-11-16 (ADR-0019, one address): code sites stay on
`<store>.frrata.shop` or the brand's domain; the Studio plan's sites domain (`frrata.store`) was dropped, and only a
preview domain is bought (O6 below).


1. Supabase → Authentication → Emails: set the **sender name** to "Frrata" and the sign-in email's **subject** to
   say "Frrata" (the sign-in page tells people to look for "Frrata" in their inbox).
2. Vercel → frata → Domains: add **frrata.com** once bought. The app keeps working on its current hosts; moving shop
   addresses is brand plan B·4, its own decision, with redirects.
3. Before the name is public: the IP India trademark search (classes 35 and 42), frrata.in at an Indian registrar,
   and the Instagram and WhatsApp handles (owner, 2026-11-07: checking these himself).

### Migrations after live

A migration whose first line is `-- apply: after-live` is a contract (frata-architecture § Definers: expand-then-contract):
it drops what the old build still calls, so it is applied only once the new build serves and the old functions have run
out. `npm run release:check` lists every one (`scripts/lib/after-live.mjs`); `scripts/prod-migrate.mjs` prints one only when
named with `--after-live`, so a release that prints migrations in order never applies one early.

### Sign-up definers: 0180 before the push, 0181 after the build is live (O1, plan `docs/plans/2026-11-23-o1-signup.md` § Deploy order)

Expand, then contract. Previews share this database (step 6): before 0181, rebase or close every open preview branch
that still calls `app_create_shop`, `app_create_shop_v2` or the 10-argument `app_partner_create_shop`.
1. **Before the push:** apply `drizzle/0180_signup_without_pickup.sql` (`node scripts/prod-migrate.mjs` prints its SQL and
   its `drizzle.__drizzle_migrations` row). Old and new builds both work: it only adds `app_create_shop_v3` and
   `app_partner_create_shop_v2`.
2. **Push;** wait until the production deployment is Ready and the old deployment's functions have run past their max
   duration (`vercel.json`).
3. **Then** apply `drizzle/0181_signup_drop_old_definers.sql` (first line `-- apply: after-live`: never with the rest) and
   its journal row: `node scripts/prod-migrate.mjs --after-live drizzle/0181_signup_drop_old_definers.sql` (without the
   flag the script refuses an after-live migration; `npm run release:check` names every one); end with
   `select to_regprocedure('app_create_shop(uuid,text,text,text,text[])'), to_regprocedure('app_create_shop_v2(uuid,text,text,text,text[],text,text,smallint,uuid)'), to_regprocedure('app_partner_create_shop(uuid,uuid,text,text,text,text,integer,integer,integer,integer)')`
   — all three null.
- **O2's 0182 never reaches production before 0181's journal row:** drizzle applies only files whose `when` is later
  than the newest row, so a 0182 row first would make 0181 skipped for good.
- **Rollback past step 3** (a Vercel rollback to a build before O1) breaks `/start` and New client store until BOTH old
  functions are re-created: v2 from `drizzle/0065_trial_signup.sql:52-107` and the 10-argument partner function from
  `drizzle/0129_partner_passkeys_access.sql:486-529` with its grants `:741-753`. **Re-run the revoke/grant** with them: a
  function re-created without its revoke is executable by anon, authenticated and service_role.

### The sign-in checked on our side: 0196 and 0200 before the push, 0199 after it is live (speed plan 1·3)

1. **Before the push:** apply `drizzle/0196_session_live_access.sql` and `drizzle/0200_staff_signout_ends_visits.sql`, each
   with its row (`node scripts/prod-migrate.mjs`). They only add `app_session_live`, `app_access_for_v2` and
   `app_staff_signout_v2`; an older build keeps calling `app_access_for` and `app_staff_signout` (left in place). Without
   0196 every signed-in request fails.
2. **On by default:** the owner confirmed the current JWT key is ECC P-256 (Supabase → JWT Keys, 2026-11-29), so the
   token is verified locally and Supabase Auth is not asked. **Rollback:** Vercel `AUTH_LOCAL_CLAIMS` = `off`
   (Production) and redeploy: every request then asks Supabase as well (`getUser`), the path before 1·3, kept one
   release (`false` and `0`, any case, also mean off; each function logs its mode once at start). A key rotation back to
   the legacy secret needs nothing: getClaims then asks Supabase itself.
   **Supabase session time-box or inactivity limits** (Authentication → Sessions) end a session only when its token next
   refreshes: with the check on, a token already issued keeps working until its `exp` (≤ 1 h) unless the same limit is
   enforced in `app_session_live` (`auth.sessions.created_at`, `refreshed_at`). Ending a session at once: delete its row.
3. **A signing key compromised:** revoke it AND delete the sessions (`auth.sessions`): the key list is cached up to 10
   minutes in each function and 10 at Supabase's edge, but a deleted session is refused on the next request.
4. **After the build is live** and the old deployment's functions have run out: `node scripts/prod-migrate.mjs --after-live
   drizzle/0201_drop_access_for_v1.sql` drops `app_access_for(uuid, uuid, text, text)` (tenancy.sql § 113 asserts it gone;
   `check:layers` refuses the name in `src/`). A rollback past it re-creates 0151's function WITH 0129's revoke/grant
   (`drizzle/0129_partner_passkeys_access.sql:735-753`): without the revoke, anon and authenticated could run it.

### The shop's setting sent ahead of the first read: `DB_PIPELINE_TENANT` (speed plan 1·7b, off until checked)

Every tenant transaction saves two round trips when `withTenant` sends `set_config` without waiting for its answer. It
ships OFF: on Postgres it is proved on the wire (`src/lib/db/__tests__/tenant-pipeline.int.test.ts`), but Supavisor's
transaction mode once lost pipelined answers outside a transaction (frata-gotchas row 29). To turn it on:
1. Previews read no secrets (no database), so the check is Production itself, at a quiet hour: set
   `DB_PIPELINE_TENANT` = `on` (Production), redeploy, click through Home, Orders, an order, Settings and a product, and
   watch Vercel's logs for 30 minutes: no `[db] a pooled connection did not answer`, no request near 60 s.
2. **Rollback:** unset it (or anything but `on`) and redeploy: the setting is awaited again, as before.

### 7. Messages: Frrata's Meta app (C1, 2026-11-07)

Until these are set, Console › Apps › Messages says "WhatsApp isn't switched on for Frrata yet" and nothing is called.

1. **Meta Business verification** of Frrata's portfolio, then a Meta app of type Business set up as a **Tech
   Provider** (developers.facebook.com → My Apps). Add the WhatsApp product.
2. **Embedded Signup**: WhatsApp → Embedded Signup → create a configuration (v4) with WhatsApp Business app onboarding
   allowed. Copy its **configuration id**. Add `frata.vercel.app` (and the console host) to the app's allowed domains.
3. **Webhook**: WhatsApp → Configuration → callback URL `https://<console host>/api/webhooks/whatsapp`, verify token = the
   value you set as `WA_VERIFY_TOKEN`. Subscribe the fields `messages`, `smb_message_echoes`, `history`,
   `smb_app_state_sync`, `account_update`, `phone_number_quality_update`, `phone_number_name_update`, and for Reviews
   `message_template_status_update` and `template_category_update` (the review template's approval and category).
4. Vercel → frata → Environment Variables (Production):
   - `NEXT_PUBLIC_META_APP_ID` (the app id) and `NEXT_PUBLIC_WA_CONFIG_ID` (step 2): public, shown to Meta's popup.
   - `META_APP_SECRET` (Sensitive): App settings → Basic → App secret.
   - `WA_VERIFY_TOKEN` (Sensitive): any random string, e.g. `openssl rand -hex 16`, the same as in step 3.
   - `PAYMENT_KEYS_SECRET` must already be set (it seals each shop's WhatsApp token too).
5. Redeploy, then connect Frrata's own test number first (dev mode). Other brands' numbers need **App Review**
   (two screencasts, recorded after C2·1) and access verification; until then Meta allows 10 new brands per 7 days.

## Analytics database (A·2, ADR-0013)

The project is in a separate Supabase account, which this session's Supabase connection can't reach, so you run these
steps yourself. Alternatively, invite that account to the project's organisation, and an agent can apply and check
them.

**A. Migrations.** Run `node scripts/ops/analytics-paste.mjs`, or ask an agent for its output. Then, in Supabase →
frata-analytics → SQL Editor, paste it and run it once. It is one transaction, and 0000 refuses to run on the main
database. The two queries at the end should list the migrations and two cron jobs, `analytics-fold` and
`analytics-maintain`. Later migrations: `FROM=0003 node scripts/ops/analytics-paste.mjs`.

**B. The app role's password** (same SQL editor): `alter role frata_app with password '<openssl rand -hex 24>';`
Don't give `frata_admin` a password until A2·5 needs it.

**C. `ANALYTICS_DATABASE_URL` in Vercel** (from A2·2; nothing reads it before then):
1. Copy frata-analytics → **Connect** → **Transaction pooler** (port 6543).
2. Change the user to `frata_app.frbyvvxxqheigcutlamj` and use the password from B.
3. Save it as **Sensitive**, **Production only**.

**D. Before shops count visits (A2·2)**, in this order:
1. Paste migration 0003: run `FROM=0003 node scripts/ops/analytics-paste.mjs` and paste the output into the SQL editor.
2. In Vercel → frata → Firewall, mirror `ops/firewall.json`, then publish:
   - a custom rule first, "Rate limit the visit beacon": path equals `/api/shop/e` → rate limit 120 per minute per IP,
     deny;
   - in "Bypass link previews", add the condition "Path does not start with `/api/`" to each user-agent condition.
3. Approve, with the lawyer, the privacy policy's wording while visits are counted (`src/domains/policies/render.ts`,
   `countsVisits`). Shops show it as soon as step 4 is on.
4. Set `ANALYTICS_INGEST_ON` = `1` in Vercel, Production only, and redeploy.
5. On a phone, open a shop in Chrome, in Safari and from Instagram, leave each tab, then ask an agent to check the
   events arrived.

**E. Admin › Speed (speed plan 2026-11-29 SP·0).** Step 1 goes BEFORE the code that sends the new numbers reaches
`main`: until 0006 is in, a phone's beacon carrying TTFB, FCP or the bag and pay times breaks the events table's metric
check, and that visit's whole beacon is lost (security review of lane M, L5). 0006 accepts the old beacons too.
1. Paste migrations 0006–0008: `FROM=0006 node scripts/ops/analytics-paste.mjs` into the SQL editor. The cron jobs
   `perf-fold` and `perf-maintain` should then be listed beside the two above.
2. Give `frata_admin` its password in this database (it may run one function here, `admin_perf`):
   `alter role frata_admin with password '<openssl rand -hex 24>';`
3. In Vercel, `ANALYTICS_ADMIN_DATABASE_URL`: the same Transaction pooler string as C, user
   `frata_admin.frbyvvxxqheigcutlamj`, the password from step 2. **Sensitive**, **Production only**.
4. In Vercel, `VERCEL_OBSERVABILITY_TOKEN`: a new team token (Account Settings → Tokens, scope the team, 90-day
   expiry) that can read observability and nothing else; **Sensitive**, **Production only**. Never the billing or the
   domains token. The hourly pull refuses it if it can read the project's env. Unset, Admin › Speed says Vercel isn't
   connected.
5. The main database's migrations (`speed_snapshots`, the extended `admin_db_health()`) go out with the release, as usual.
6. On the main database, check that no app role can read pg_stat_statements' own views (the extension grants them to
   PUBLIC where it is installed by hand): `select has_table_privilege('frata_builder', 'extensions.pg_stat_statements',
   'select')` should be false; if not, `revoke all on extensions.pg_stat_statements, extensions.pg_stat_statements_info
   from public` (staff read them only through `admin_db_health()`).

## Later

- `CRON_SECRET` (Sensitive): the daily cron in `vercel.json` (03:17 UTC) is refused
  without it. It is the safety net for Razorpay and WhatsApp events; each event is also
  processed the moment it arrives.
- `PAYMENT_KEYS_SECRET` (Sensitive, Production): replace the placeholder with
  `openssl rand -base64 32` **before any merchant connects Razorpay** — changing it
  later makes saved keys unreadable and those shops must reconnect. Each shop's
  Razorpay webhook secret is made by Frata per shop (Settings → Online payments);
  there is no platform-wide Razorpay secret.
- `TRIAL_CLAIM_SECRET` (Sensitive, **Production only**): `openssl rand -base64 32`. Without it no shop gets a trial
  (one trial per business is keyed by it); never change it once set.
- `FRRATA_WA_PHONE_NUMBER_ID`, `FRRATA_WA_TOKEN` (Sensitive), `FRRATA_WA_SIGNUP_TEMPLATE`, `FRRATA_WA_TEMPLATE_LANG`
  (**Production only**: a preview would send from Frrata's number): Frrata's own WhatsApp number and its approved
  copy-code authentication template. All set, with `TRIAL_CLAIM_SECRET`, turns on the WhatsApp code at sign-up.

### Frrata's own WhatsApp number (the sign-up code)

Owner steps, about an hour plus Meta's template review. Facts: frata-integrations § Sign-up code (checked 2026-11-08).
This is Frrata's number, separate from the Tech Provider app that connects merchants' numbers. No GST or business
verification is needed to start; unverified, it reaches 250 different people a day (plenty for sign-ups). Verify the
business once the company exists to lift that.

1. **A number** that can take an SMS or a call and is **not on WhatsApp** (a new SIM is simplest; a number on the
   WhatsApp app must delete that account first).
2. **business.facebook.com** → create a business portfolio "Frrata" (India, INR — the currency cannot change later).
3. **developers.facebook.com** → My Apps → Create app → Business → link it to that portfolio → add **WhatsApp**.
   Use a new app, not the Tech Provider one.
4. App → WhatsApp → **API Setup** → Add phone number → display name "Frrata" → verify with the code Meta sends.
   Copy the **Phone number ID** shown there.
5. **WhatsApp Manager → Payment settings** → add a card (templates do not send without one; Meta charges in INR + GST).
6. **WhatsApp Manager → Message templates → Create**: category **Authentication**, name `frrata_signup_code`,
   language English, delivery **Copy code**, add the security line, code expires in **10 minutes**. Submit; approval
   is usually minutes to hours. Note the language code it shows (`en` or `en_US`).
7. **Business settings → Users → System users** → Add (Admin) → Assign assets: the app and the WhatsApp account, full
   control → **Generate token**, expiry *Never*, permissions `whatsapp_business_messaging` and
   `whatsapp_business_management`. Copy it once; it is not shown again.
8. **Vercel → frata → Settings → Environment Variables**, Production only:
   `FRRATA_WA_PHONE_NUMBER_ID` (step 4), `FRRATA_WA_TOKEN` (step 7, Sensitive), `FRRATA_WA_SIGNUP_TEMPLATE` =
   `frrata_signup_code`, `FRRATA_WA_TEMPLATE_LANG` = the code from step 6. Redeploy (or push to `main`).
9. Test: sign up at /start with your own mobile — the "WhatsApp number" step appears and the code arrives.
- Supabase Pro before real merchants: free projects pause after a week idle and
  have no backups. Vercel Pro too: Hobby is non-commercial, and allows 100 deployments a day, 100 builds an hour and one
  at a time (the limit hit on 8 Nov), one WAF rate-limit rule per project, and cron once a day (±59 min; Vercel calls
  Cron Jobs "legacy", moving to Schedules). Pro is $20 a month with one deploying seat and $20 of usage
  (vercel.com/docs, 2026-07-15 to 09-16).
- **Before WhatsApp COD confirmations (or any outbox sender) ship** (owner, 2026-11-08: "will upgrade to Pro
  later"; review P5):
  1. ~~Vercel Pro and a frequent outbox schedule~~ — done 2026-11-11 (owner upgraded to Pro): `/api/cron/drain` every
     5 minutes (`vercel.json`); a sender also drains straight after its commit (`drainSoon`).
  2. ~~The outbox claim moves to a definer~~ — done 2026-11-11 (drizzle/0096): `app_outbox_claim` / `app_outbox_settle`,
     and the `outbox` policies lost their no-shop branch; `outbox` is off check:tenant's OPEN_FOR_APP.
- **Previews off production** (review S1; spec `docs/specs/2026-11-12-previews-off-production.md`):
  - Done 2026-11-12 (through the Vercel connection): `BLOB_READ_WRITE_TOKEN`, `BLOB_STORE_ID`, `BLOB_WEBHOOK_PUBLIC_KEY`
    are Production only; `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` are Production and Development.
    The database URLs were already Production only (checked 2026-11-09). Vercel Authentication covers every deployment
    except custom domains. The app reads every secret through `secret()` (Production only on Vercel; `check:config`).
  - **Owner, still to do:**
    1. Vercel → Storage → frata-blob: rotate the read-write token (past preview builds were made with it), then make
       sure the new `BLOB_READ_WRITE_TOKEN` is Production only.
    2. Vercel → frata → Deployments: delete old preview deployments (each keeps the values it was built with).
    3. Supabase → Authentication → URL Configuration: remove `https://*-premabnrj-dots-projects.vercel.app/auth/callback`.
    4. Vercel → frata → Settings → Environment Variables: "Automatically expose System Environment Variables" on.
    5. Multi-factor sign-in on the Supabase and Vercel accounts (anyone with Supabase SQL access can bypass app checks).
    6. Meta: the app's OAuth redirect list holds production URLs only.

### Frrata's Google app (Search Console and Google Shopping for merchants — search and sharing S·4)

Facts and sources: frata-integrations § Google (checked 2026-11-09). Two stages: **now** (prepare, verify the brand,
test with up to 100 accounts) and **after "Connect Google" is built** (the scope review needs a video of it working).

**Now — before the console**
1. Own **frrata.com** and verify it in Search Console as a *Domain* property (DNS TXT record at `@`), signed in with
   the Google account that will own the Cloud project. Keep the TXT record for good.
2. Publish on frrata.com: a homepage that says what Frrata does with Search Console and Google Shopping (not only a
   login page, linking the privacy policy); a privacy policy (`/privacy`) naming the Google data read (search queries and
   clicks, sitemaps, site ownership, product listings), how it is used and stored, that it is never shared or sent to
   ad platforms (Google's Limited Use policy); terms (`/terms`).
3. The console's sign-in callback should live on a frrata.com host (e.g. `app.frrata.com`): every redirect host must be
   an authorized, verified domain, and frata.vercel.app is not ours to verify. (Plan this with own domains.)

**Now — Google Cloud console**
4. console.cloud.google.com → create two projects: **frrata-prod** and **frrata-dev** (Google requires one per tier;
   previews and localhost use dev).
5. In each: APIs & Services → Library → enable **Google Search Console API**, **Site Verification API**, **Merchant API**.
6. Google Auth Platform (console.developers.google.com/auth/overview) → **Get started**: App name `Frrata`, user support
   email, Audience **External**, developer contact email.
7. **Branding**: logo `docs/brand/png/frrata-icon-120.png`; home page `https://frrata.com/`, privacy
   `https://frrata.com/privacy`, terms `https://frrata.com/terms`; Authorized domains: `frrata.com` (add it first).
8. **Clients → Create client → Web application**, name "Frrata web": JavaScript origin `https://app.frrata.com`; redirect
   URI the exact callback S·4 uses (we will send it). **Download the secret at once — it is shown only once**; it goes
   into Vercel (Production only), never in chat. The dev project gets its own client for `http://localhost:3000`.
9. **Data Access → Add or remove scopes → Manually add**: `https://www.googleapis.com/auth/webmasters`,
   `https://www.googleapis.com/auth/siteverification.verify_only`, `https://www.googleapis.com/auth/content`. Take a
   screenshot of which table (non-sensitive / sensitive / restricted) each lands in and send it to us.
10. **Audience**: stay in **Testing**; add up to 100 test users (you, pilot merchants). In Testing, connections expire
    after 7 days.
11. **Branding → Verify branding** (minutes; a manual review 2–3 business days), then **Publish branding** within 7 days.
12. Merchant API registration: create Frrata's own Merchant Center account (frrata.com as its verified website, you as
    Admin); we call `registerGcp` once from each project (not per merchant).

**Later — once "Connect Google" works (S·4)**
13. Record an English video, upload it to YouTube as **Unlisted**: the click on Connect Google, the consent screen
    showing "Frrata", the address bar with `client_id=…`, and each permission in use (searches appear, a sitemap is
    submitted, the shop's address is verified, a product appears in Merchant Center).
14. Audience → **Publish app**; Verification Center → Prepare for verification → paste the per-scope reasons (we write
    them) and the video link → Submit. Reply to Google's emails quickly; sensitive scopes take up to ~10 business days.
    Do not publish before this: an unverified production app allows only 100 users for its whole life.

### Own domains (shop addresses D·2) — turning them on (owner, ~5 minutes)

State (2026-11-09): built and live in production, switched off until these three variables exist. Nothing calls
Vercel's API until then.

**1. Create the token (Vercel → your avatar → Account Settings → Tokens, https://vercel.com/account/tokens):**
- Create Token → Name `frrata-domains` → Scope **premabnrj-dot's projects** (the team, not your personal account) →
  Expiration: 1 year (put the renewal date in your calendar; an expired token turns connecting off, nothing breaks).
- Copy the token once (Vercel shows it only now). Never paste it in chat, a commit or a document.

**2. Add three variables (Vercel → `frata` → Settings → Environment Variables → Add New):**

| Key | Value | Environments | Sensitive |
|---|---|---|---|
| `VERCEL_API_TOKEN` | the token from step 1 | **Production only** (untick Preview and Development) | **Yes** |
| `VERCEL_PROJECT_ID` | `prj_7FMo28q5WaWJTR8knTAo6lpe443v` | Production only | no (not a secret) |
| `VERCEL_TEAM_ID` | `team_bqC0of2bJVsfNi2b8fKOPaEx` | Production only | no (not a secret) |

The two IDs are this project's and team's (read from Vercel 2026-11-09; also under Project → Settings → General →
Project ID, and Team → Settings → General → Team ID). Optional: `DOMAIN_CAPACITY` — leave unset on Hobby (50); set
it to `100000` after moving to Pro. Never Preview: a preview build must not add or remove production domains.

**3. Redeploy:** Deployments → the latest Production deployment → ⋯ → Redeploy (or any push to `main`).

**4. Check:** Settings › Web address in the console shows **Connect a domain**. If it doesn't, the token or project id
is missing or not in Production.

On Vercel Pro (2026-11-12): the background check runs every 10 minutes (`vercel.json`); **owner step:** set
`DOMAIN_CAPACITY` to `100000` in Vercel (Production). Still to come: the frrata name redirecting to a main domain
(D2·9 follow-up).

### Video for shops: Frrata's Mux (V1, 2026-11-09)

State (2026-11-09): steps 1–3 done by the owner (four variables, Production only, Sensitive); step 4's redeploy is
this commit's build; Signal 1.1.0's release and a first real upload are next.

Facts: frata-integrations § Mux. Built and tested end to end against a stand-in; nothing calls Mux until these are set.
1. In Mux, the **Production** environment: copy its **environment id** (Settings › Environments; not a secret).
2. Vercel → `frata` → Settings → Environment Variables, **Production only, Sensitive** (never Preview: previews share
   the production database): `MUX_TOKEN_ID`, `MUX_TOKEN_SECRET` (the access token pair), `MUX_ENVIRONMENT_ID` (step 1).
3. Mux → Settings → Webhooks (Production environment): URL `https://frata.vercel.app/api/webhooks/mux`; copy its
   signing secret into `MUX_WEBHOOK_SECRET` (Production, Sensitive). `MUX_WEBHOOK_SECRET_PREVIOUS` stays unset (used
   only while a new webhook replaces the old one). Signing keys are not used (playback is public).
4. Redeploy (push to `main`), then Admin › Themes → **Signal 1.1.0** → Release (1.0.0 has no video; shops move up when
   they next try or update the theme).
5. Before launch: ask Mux in writing that hosting merchants' loops inside Frrata is allowed, and where data is stored;
   add Mux to Frrata's sub-processors.


### EkCode — shopper sign-in and WhatsApp (ADR-0009, spec `docs/specs/2026-11-09-shopper-login.md`)

What the owner does, in order. Secrets go straight into Vercel, never into a chat. Variable names are the ones the P1
plan will use; the plan may rename one, and this list follows it.

**A. Start now (no code needed; the long waits)**
1. **Domain.** Buy `ekcode.in` (and `ekcode.com` if free, to protect the name). Tell the agent the names bought; DNS
   records come in step B1.
2. **Company for Meta.** Meta's business verification needs the legal entity (incorporation certificate or GST
   certificate, and a matching website/email). Unverified, the number reaches only 250 different people a day.
3. **A new SIM** that has never been on WhatsApp, for EkCode's number. Not Frrata's sign-up number: EkCode needs its
   own, named "EkCode".
4. **Counsel** (an Indian privacy/tech lawyer), with the spec and mockup: (a) EkCode's notice, privacy policy and terms;
   (b) the merchant terms' data-processing clause; (c) "Save this address to EkCode" starting ticked; (d) English only until the owner plans other languages.
   (e) EkCode on by default in every store's checkout (the spec's A4(d)). The owner ruled it on 2026-11-16 ("frrata
   switch on it's own shopper sign in service in merchant's checkout by default"). Before real shoppers, counsel words
   the store privacy paragraph (`src/domains/policies/render.ts`, marked as a draft) and the merchant terms' line.
5. **Grievance contact**: Priti Bag, `privacy@ekcode.in` (owner, 2026-11-09). Create the mailbox on ekcode.in.
6. Optional: a trademark search and filing for "EkCode" (classes 9, 35, 42).

**B. When the agent says the ekcode.in pages are deployed (first P1 task)**
1. **DNS.** Vercel → frata → Settings → Domains → add `ekcode.in` and `www.ekcode.in`; at the registrar add the records
   Vercel shows (A `76.76.21.21` for the apex and a CNAME for www, or whatever Vercel lists). Wait for "Valid".
2. **EkCode's WhatsApp number** — in **its own business portfolio** "EkCode" (business.facebook.com → Create a business
   portfolio; India, INR; same company), not Frrata's: a restriction on Frrata's merchant-side (Tech Provider) portfolio
   cannot stop sign-in, and the daily limits are not shared (ADR-0010). Verify this portfolio too (A2's documents):
   - WhatsApp Manager → Add WhatsApp account "EkCode" → add the SIM's number → display name **EkCode** → verify by SMS
     or call. Meta checks the name against ekcode.in, which must be live (B1). Copy the **Phone number ID**.
   - Payment settings: the portfolio's card covers it (INR + GST).
   - Message templates → Create → **Authentication**, name `ekcode_signin_code`, English, **Copy code**, security
     line on, expires in **10 minutes**. Note the language code (`en` or `en_US`).
   - Two-step verification: set a 6-digit PIN on the number (needed for the blue tick later).
3. **The app and its webhook.** developers.facebook.com → Create app (Business) linked to the EkCode portfolio → add
   WhatsApp. WhatsApp → Configuration → callback URL `https://frata.vercel.app/api/webhooks/ekcode`, verify
   token = `EKCODE_WA_VERIFY_TOKEN` below; subscribe `messages`, `message_template_status_update`,
   `template_category_update`, `phone_number_quality_update`, `phone_number_name_update`. App → Settings → Basic →
   Privacy policy URL `https://ekcode.in/privacy`; switch the app to **Live**.
4. **Token.** EkCode portfolio → Business settings → System users → Add (Admin) → Assign assets: the app and EkCode's
   WhatsApp account (full control) → Generate token, never expires, `whatsapp_business_messaging` +
   `whatsapp_business_management`.
5. **Email — not now (owner, 2026-11-09: planned once SES is connected).** When it is planned: AWS console → SES (ap-south-1) → Identities → Create identity →
   Domain `ekcode.in` → add the 3 DKIM CNAMEs and the MAIL FROM records it shows at the registrar → request
   **production access** (use case: one-time sign-in codes, ~1–2k a day). IAM → a user allowed only `ses:SendEmail`
   from that identity → access key. DMARC TXT at `_dmarc.ekcode.in`: `v=DMARC1; p=none; rua=mailto:privacy@ekcode.in`.
6. **Vercel → frata → Environment Variables, Production only** (a preview must never send from EkCode's number):
   - `NEXT_PUBLIC_EKCODE_HOST` = `ekcode.in` (public: the host the shops redirect to; unset = EkCode off everywhere)
   - `EKCODE_WA_PHONE_NUMBER_ID` (B2), `EKCODE_WA_TOKEN` (B4, Sensitive), `EKCODE_WA_AUTH_TEMPLATE` =
     `ekcode_signin_code`, `EKCODE_WA_TEMPLATE_LANG` (B2), `EKCODE_WA_VERIFY_TOKEN` (Sensitive, `openssl rand -hex 16`),
     `EKCODE_META_APP_SECRET` (Sensitive, the EkCode app's secret)
   - Two key rings, Sensitive, each entry `openssl rand -base64 32`: `EKCODE_PHONE_PEPPERS` = `p1:<key>` (phone
     lookups) and `EKCODE_SEAL_KEYS` = `k1:<key>` (sealed phones, names and addresses). Keep copies in a password
     manager. **To rotate**: put the new entry first (`k2:<new>,k1:<old>`) and redeploy — new data uses the new key, old
     data still opens, and an account moves to the newest phone key at its next sign-in. **Never remove an old entry**
     (there is no re-seal job yet: an old seal key still opens every value sealed with it), and never just replace one:
     that locks every shopper out.
   Push to `main` (or Redeploy). Test: a demo shop → Continue with EkCode → your own mobile → the code arrives.

**C. Before EkCode reaches a real shopper**
1. Counsel's answers on A4 (a)–(c), and the notice text final.
2. **Supabase Pro** (backups, point-in-time recovery: the vault holds shoppers' phones and addresses).
3. **Preview deployments off production** — see § Previews off production above (Vercel part done 2026-11-12; owner
   steps listed there).
4. **Meta business verification** done (A2) and the number past 2,000 a day; Admin › EkCode › WhatsApp shows the step.
5. Your approval of the P1 build on a demo shop.

**Running EkCode on by default (spec `docs/specs/2026-11-16-ekcode-default-on.md` E5)**
- Admin › EkCode › Overview shows **Busiest hour, 7 days** against *Codes, every store, an hour* (`globalHour`), and a
  band at 80%. When the band shows, open Edit limits and set it to the number the band gives (about 3× the busiest 60
  minutes). A new limits version takes effect at once. Ask Meta for the 100K-a-day tier before about 400 stores offer
  EkCode.
- **A sale day for one store:** Admin › EkCode › Stores → the store → More → Change daily cap (`raised_cap`, with a
  reason). It stays until you change it. After the sale, set it back to the plan's number, which the dialog shows.
- On Launch, the breaker never trips unless the cap is raised. The daily cap of 100 stops codes before the breaker's
  200. A raise to 200 or more brings the breaker back for that store.
- A store at its daily cap loses EkCode until its last 24 hours fall under the cap. At the hourly limit, every store
  loses it until the last hour falls under. Guest checkout still works.
- **Before real shoppers** (security review 2026-11-16, MED): a store whose privacy page is in its own words still offers
  EkCode; Settings only asks it to add the line, and the check passes any page that names EkCode. Before a store with
  real shoppers, either keep EkCode off where a rewritten privacy page lacks the lines, or add them to it.

**D. Later**
- ~~Vercel Pro and the 5-minute outbox schedule~~ — done 2026-11-11 (`/api/cron/drain`).
- **Blue tick**: 30 days after the number goes live → WhatsApp Manager → the number → Request Official Business Account.
- Confirm the allowances (600 / 6,000 / 20,000) after the pricing review.

### Email — Amazon SES (ADR-0011, plan `docs/plans/2026-11-11-email.md`)
**Status (2026-11-11): live.** ap-south-1; frratamail.app and notify.frrata.shop verified (SPF, DKIM, DMARC pass);
SNS `frrata-ses` (SignatureVersion 2) confirmed to `/api/webhooks/ses`; sets `shops` and `notices`; tenant `frrata`;
OIDC role `frrata-ses`; sign-in codes through the Supabase Send Email hook from `Frrata <notices@notify.frrata.shop>`.
**Production access granted (2026-11-11, case 179441775400698):** 50,000 a day, 14 a second; enforcement healthy. A send
over 14 a second is throttled (429) and waits in the outbox (`Later`, no attempt spent). Ask for more in SES → Account
dashboard before a festive sale nears either limit. **Open:** before `frrata.shop` goes to the Public Suffix List, `_dmarc.notify.frrata.shop` exists or notices move to the
frratamail domain (one-address plan P4b·1). Stores stay on `frrata.shop`; Frrata's public domain is `frrata.com` (owner,
2026-11-16). *(Was: "the notices domain moves … frrata.shop main site, frrata.store shops", stale since that call.)*
Nothing here passes through an agent: no AWS key exists anywhere (the app reaches SES through Vercel OIDC). Region
**Asia Pacific (Mumbai) ap-south-1** for every step.

**A. Today**
1. **AWS account:** root user with MFA; a $20 billing alarm (Billing → Budgets).
2. **Production access, early** (SES → Account dashboard → Request production access): Mail type **Transactional**,
   website `https://frrata.shop`, tick the acknowledgement. First reply within 96 hours. When asked for volume: up to
   1,000,000 a day, 50 a second at festive peaks.
3. **Identities** (SES → Identities → Create identity → Domain): `frratamail.app` (shops' order emails) and the notices
   domain (`notify.<Frrata's domain>`), each with Easy DKIM 2048 and a custom MAIL FROM (`bounce.<domain>`). Paste the
   records SES shows to the agent: frratamail.app is on Vercel DNS, so the agent adds them (3 DKIM CNAMEs, MX + SPF for
   bounce, and `_dmarc` TXT `v=DMARC1; p=none;` — no `rua`: frratamail.app has no inbox to receive reports).
   **Done for frratamail.app (2026-11-11, ap-south-1):** identity created by the owner, six records added and resolving.
4. **SNS topic** (SNS → Topics → Standard, name `frrata-ses`): Edit → Message signing → **SignatureVersion 2**. Copy its
   ARN → Vercel `SES_SNS_TOPIC_ARN`.
5. **Configuration sets** (SES → Configuration sets): `shops` and `notices`. In each: Suppression list → **account-level
   suppression off** (ours, per shop, is the only list); Event destination → SNS `frrata-ses`, events **Delivery,
   Hard bounces/Bounces, Complaints, Rejects** only; "Include original headers" off.
6. **Frrata's tenant** (SES → Tenants → Create): name `frrata`; associate the notices identity and the `notices` set.
   Shops' tenants are created by the app.
7. **OIDC** (IAM → Identity providers → Add → OpenID Connect): URL `https://oidc.vercel.com/premabnrj-dots-projects`,
   audience `https://vercel.com/premabnrj-dots-projects`.
8. **Role** (IAM → Roles → Web identity → that provider), name `frrata-ses`. Trust condition:
   `oidc.vercel.com/premabnrj-dots-projects:sub` = `owner:premabnrj-dots-projects:project:frata:environment:production`
   (previews are refused). Inline policy: `ses:SendEmail` on both identities and both configuration sets and
   `arn:aws:ses:ap-south-1:<account>:tenant/*`; `ses:CreateTenant` and `ses:CreateTenantResourceAssociation` on
   `*`. Copy the role ARN → Vercel `SES_ROLE_ARN`; your 12-digit account id → `SES_ACCOUNT_ID`.
9. **Vercel env (Production only):** `SES_ROLE_ARN`, `SES_ACCOUNT_ID`, `SES_SNS_TOPIC_ARN`,
   `EMAIL_SHOP_DOMAIN=frratamail.app`, `EMAIL_NOTICES_FROM=Frrata <notices@notify.<Frrata's domain>>`, `EMAIL_KEYS`
   **For now (owner, 2026-11-11): the notices domain is `notify.frrata.shop` until frrata.com is ready** (`notify`,
   `notices` and `bounce` are reserved shop names, `src/domains/signup/slug.ts`).
   (`e1:` + 40 random characters; generate with `openssl rand -base64 30`).

**B. When the agent says the email routes are deployed**
1. **SNS subscription:** topic `frrata-ses` → Create subscription → HTTPS →
   `https://frata.vercel.app/api/webhooks/ses`; "Raw message delivery" off. It confirms itself within a minute.
   Delivery policy: 100 retries, max delay 60 s.
2. **Sign-in email:** Supabase → Authentication → Hooks → Send Email hook → HTTP →
   `https://frata.vercel.app/api/auth/send-email`; generate the secret → Vercel `SEND_EMAIL_HOOK_SECRET`; redeploy.
   Then Authentication → Rate limits → emails per hour: 300.
3. Sign in once to check; tell the agent.

### Storefront API — turning it on (V1, ADR-0018; plan `docs/plans/2026-11-15-v1-storefront-api.md`)
Nothing answers until these are done; the migrations go first (the orchestrator applies them at release).
1. **The host.** In Vercel → frata → Domains, add `api.frrata.shop` (a subdomain of the shop domain: it needs no new
   DNS zone; `api` is a reserved store name, so no shop can take it).
2. **The variable.** In Vercel → frata → Environment Variables, Production: `NEXT_PUBLIC_API_HOST=api.frrata.shop`.
   Redeploy (a public value is built in).
3. **The firewall.** In Vercel → frata → Firewall, add the first three rules of `ops/firewall.json` exactly, in that
   order, above every other rule: the path rule (on), the per-IP rate rule (on, 600 a minute), the kill switch (OFF).
   Publish. `src/domains/storefront-api/__tests__/waf.test.ts` keeps the path rule in step with the routes.
4. **Check.** `curl -s https://api.frrata.shop/2026-12/openapi.json | head -c 80` answers `{"openapi":"3.1.0"…`;
   `curl -si https://api.frrata.shop/` is a 403 from the firewall.
5. **Kill switch.** Turning the third rule on stops the whole API at once; partner sites keep their stale pages, shops
   and checkout are untouched.

### Storefront API SA1b — the bag link, previews, the docs (plan `docs/plans/2026-11-16-sa1b.md`)
After SA1b's migration is applied and the release is live:
1. **The preview secret.** Run `openssl rand -base64 32` on your own computer and copy the line it prints. In Vercel →
   frata → Settings → Environment Variables, add `STOREFRONT_PREVIEW_SECRET` with that value: **Production only**,
   **Sensitive**. Redeploy. Until it is set, Preview on website is hidden and every preview is refused; everything else
   works. Changing it later ends every preview link (they last 10 minutes anyway).
2. **The firewall's path rule.** In Vercel → frata → Firewall, edit the first rule ("Storefront API: refuse any other
   path"). As entered on 2026-11-15 it is *Hostname equals api.frrata.shop* AND *Request Path does not start with
   /2026-12/*, which would deny the docs. Add these conditions to the same group (AND), then Publish:
   *Request Path does not start with /docs* · *Request Path does not equal /llms.txt* · *Request Path does not start
   with /_next/static/* · *Request Path does not equal /*. The new API paths (`preview/…`, `facets`, `filter/page/{n}`)
   are under /2026-12/ and need nothing. `ops/firewall.json` keeps the full regex as the target if the dashboard
   later offers one.
3. **Check.** `curl -si https://api.frrata.shop/` is a 307 to `/docs`; `https://api.frrata.shop/docs` shows the docs;
   `curl -s https://api.frrata.shop/llms.txt | head -1` is `# Frrata Storefront API`.
4. **The starter's public repo** (when the first partner needs it): create `frrata/starter` on GitHub (public) and ask
   the agent to publish `kit/starter` into it. Settings › Website's "Starter code" link points there.
5. **Build the first site with Claude Code** (owner, 2026-11-15: "let's use our own claude code first"). The starter
   ships a `CLAUDE.md` with its rules and `npm run check` (CI blocks on it), so the same mistakes are caught whoever
   writes the code.
   1. `git clone https://github.com/frrata/starter my-shop && cd my-shop && npm install` (until the public repo
      exists, copy `kit/starter` from this repo).
   2. In the brand's console, Settings › Website › Create key › **Test**. Put it in `.env.local` as
      `FRRATA_KEY=frs_test_…`. Never in a file git tracks.
   3. `npm run dev`, then open Claude Code in the folder and ask for the change.
   4. Work on a branch and push it: Vercel builds a preview of the branch. `npm run check` and the build must pass.
   5. Merge to `main` to publish. In the site's Vercel project, set `FRRATA_KEY` to the **live** key (Production,
      Sensitive) once the store opens.

## Owner steps from the Studio and one-address decisions (owner, 2026-11-16: "approve all")
Decision page: https://claude.ai/artifact/ChPS16kSEiabXz4J5Q7ALT. Each step unblocks the phase named.
1. **O23 · Vercel billing — answered 2026-11-16.** Team premabnrj-dots-projects is on Pro with usage billing. Vercel's
   billing record for 13–14 Nov shows no flat-rate CDN line: CDN requests and Fast Data Transfer are metered and fall
   inside the plan's included usage ($0 billed, "Committed"); about $0.47 was billed that day, mostly build minutes. The
   Runtime Cache migration banner (Legacy Data Cache, 53.6K reads in 30 days) needs nothing: Vercel moves the team itself
   and the cost at that volume is cents. Pricing hosting (decision 18) uses the pilot's own 30 days (P5·0, V2a·11).
2. **S19 · GST — answered 2026-11-16 (owner): Frrata claims the GST input credit on every bill it pays** (Anthropic,
   Vercel, GitHub, Supabase, AWS and the rest). Costs in `frata-unit-economics` are taken net of GST from now on; this is
   never asked again.
3. **S3 · Claude Console — done 2026-11-16.** Still to do in it, when convenient: workspaces `studio` and `studio-eval`,
   each with a monthly spend limit (suggested: `studio-eval` $100, `studio` $300 until the 20-task proof prices it). When
   the agent spike starts (V3a·1), this session sends a secure form for a `studio-eval` API key; never paste a key in chat.
   Later (V3a) the Managed Agents webhook is registered in the Console and its signing secret goes into Vercel
   (Production, Sensitive): the session gives the exact steps then.
4. **S8 · GitHub — done 2026-11-16 as `frrata` (https://github.com/frrata); changed 2026-11-24 (owner: "A new GitHub
   organisation named FrrataGit in the same account"): the organisation is now `FrrataGit`**, Free plan, Actions off. Make it,
   then move the starter into it; `frrata` stays only until nothing points at it.
   Partner sites live there instead of `frrata-sites`. Turn on Settings › Authentication security › **Require two-factor
   authentication** (free). Upgrade to **Team** before V2a puts the first partner site in it: branch rulesets on private
   repositories need Team (about $4 a member a month). The fleet's own repository stays outside it (decision S8).
5. **S22 · Vercel teams** — ONE new team now, so partner sites never share Frrata's own team or its secrets (owner,
   2026-11-22: "keeping one vercel account for pilot/testing"; ADR-0017 "The decision as it stands" rule 3). The existing
   `frata` team keeps hosting the pilot only. The step-by-step for this and the other accounts is
   `docs/setup-studio-hosting.md`. In Vercel, open the
   team switcher (top left) › **Create Team**, once:
   - `frrata-sites`: where partner websites AND Frrata's build service that deploys them are hosted; staging is
     projects inside it. **Pro.** Then Settings › Deployment Protection › **Standard Protection** on.
   - **Before outside partners' code is live** the team splits into three, as first drawn: `frrata-sites`,
     `frrata-fleet` (the build service) and `frrata-sites-staging`, each Pro, with the P5·1 spike re-run across teams
     and the pen test. Not now.
   A Pro team is $20 a month plus its usage; nothing is hosted there until V2a. Then add this session's Vercel
   access to it (the Vercel connector asks). Unblocks: V2a.
6. **O4 · the store domain** — changed twice on 2026-11-24. First: "We need to replace frrata.shop with frrata.store (I can
   renew this for 3 years)" (superseded). Then (owner): "It would be actually frrata.online for merchant subdomains":
   the store domain is **`frrata.online`**; get it for 3 years (whether you already hold it, the registrar and the price:
   the repo does not say). `frrata.shop` becomes Frrata's public site ("public domain can be frrata.shop"); its earlier
   figure (about ₹9,150 with GST at Hostinger) was for its own renewal. Then the Public Suffix List submission (P4b) is
   opened from your GitHub account, for `frrata.online`.
7. **O6 · Preview domain** — decided twice on 2026-11-24: "preview domain can be: frratapreview.store (can buy for 3
   years)" (superseded), then "frratapreview.online for the testing": buy **`frratapreview.online`** (the earlier
   estimate, about ₹3,200, was for a `.com`; the price of a `.online` name is not in the repo).

### Studio's agent on one test store, Frrata staff only (V3a; plan `docs/plans/2026-11-22-v3a-runtime.md`, ADR-0020)
What is built: Studio at `/partner/studio`, its Managed Agents runtime behind `src/lib/studio/runtime.ts`, the per-minute
cron `/api/cron/studio`, migrations 0166–0167 (applied by the orchestrator at release, never by this lane). The model
for all testing is `claude-haiku-5-5` (`src/domains/studio/model.ts`). Spend caps (per turn, per person per India day,
for the platform per day, open sessions) live in the database and `src/domains/studio/spend.ts`.
1. **`STUDIO_ANTHROPIC_KEY` — done 2026-11-23** (Production only, Sensitive): a new key of the **`studio-eval`** workspace
   with its spend limit on (owner's choice). **Residual M3:** anything holding the eval environment's key can reach
   Production's sessions in that workspace. **Before any partner uses Studio:** make the `studio` workspace, its own spend
   limit and its own key, and replace this one (the plan's Residuals).
2. **`DATABASE_URL_BUILDER` — done 2026-11-22** (every read tool runs as `frata_builder`).
3. **The agent and its environment.** `ant apply` of `studio/agents/frrata-agent/` in the `studio-eval` workspace (or
   `frata-studio-eval` does it), then in Vercel (Production): `STUDIO_AGENT_ID`, `STUDIO_AGENT_VERSION` (the version the
   apply printed: every change to `agent.md` is a new version, and the app refuses a live agent that differs from the
   committed file), `STUDIO_ENVIRONMENT_ID`. Never `STUDIO_ANTHROPIC_BASE` (tests only; refused on Vercel).
   **Version 2 since 2026-12-04** (preview_build available): applied with the repo's SDK from `frata-studio-eval`
   (`client.beta.agents.update`; no `ant` CLI is installed there), read back field by field; the environment unchanged.
4. **The switch.** `STUDIO_OPEN=staff` (Production, Sensitive) opens Studio to Frrata staff who are also the store's
   partner, with both passkey checks. **To stop the agent:** set `STUDIO_OPEN` to `off` (or remove it) and redeploy; the
   cron then ends every open session and revokes its build key. For a stop that cannot wait for a deploy, **revoke the
   workspace key** in the Claude Console as well: nothing can then reach Anthropic, and the cron still ends sessions and
   revokes keys. There is no Frrata Admin screen for this yet (owner call 4).
5. **Before the first live turn:** the R8 probe (domain fronting) runs in `frata-studio-eval` on the orchestrator's
   word, against a Frrata-owned echo preview (`SPIKE_FRONT_ECHO_HOST`). The workspace's spend limit stays on.

### Studio's previews: Vercel's `repository_dispatch` to the Frrata fleet App (V2a 1·8b, 2026-12-04)

Vercel no longer creates GitHub Deployments for frrata-sites, so the card waits on "Building" until the Fleet App hears
Vercel's `repository_dispatch` instead (plan `docs/plans/2026-11-24-v2a-builds-and-previews.md` § 1·8b). No new secret: the same
App webhook to `https://frata.vercel.app/api/webhooks/github` and its `GITHUB_WEBHOOK_SECRET`.

1. **Migration first.** Apply `drizzle/0212_sites_vercel_dispatch.sql` (`node scripts/prod-migrate.mjs drizzle/0212_sites_vercel_dispatch.sql`
   prints the SQL and the `drizzle.__drizzle_migrations` row) before the push that ships the route change.
2. **GitHub › Organization FrrataGit › Settings › Developer settings › GitHub Apps › Frrata fleet › Permissions & events.**
   Repository permissions › **Contents: Read-only**. Subscribe to events › tick **Repository dispatch** (keep Deployment status).
   **Save changes**.
3. **Accept the new permissions:** FrrataGit › Settings › GitHub Apps (Installed GitHub Apps) › Frrata fleet › **Configure** ›
   **Review request** › **Accept new permissions**. Until then GitHub sends no dispatch.
4. **Check:** the next Studio build (or Vercel › frrata-sites › the site's project › the deployment › Redeploy) shows a
   `repository_dispatch` in the App's Advanced › Recent Deliveries answered `200 {"ok":true,"code":"stored"}`, and the card turns to
   the preview. Send the first delivery's body (no secret in it) so the fixture and the pins it confirms (`vercel[bot]`, `preview`)
   can be recorded.

### Studio's previews: the cron asks Vercel (V2a 1·8c, 2026-12-04)

Neither GitHub's `deployment_status` nor Vercel's `repository_dispatch` reached the Fleet App on 2026-12-04 (Recent
Deliveries showed neither), and account webhooks are not available on frrata-sites' Pro trial. So Studio's per-minute cron
asks Vercel for each pushed preview's state (`src/lib/sites/vercel-builds.ts`, `GET /v6/deployments`). The webhook steps
above stay: whichever answer comes first fills the row. Until the token is set, nothing is polled.

1. **Migration first.** Apply `drizzle/0213_sites_build_poll.sql` (`node scripts/prod-migrate.mjs drizzle/0213_sites_build_poll.sql`
   prints the SQL and the `drizzle.__drizzle_migrations` row) before the push that ships the poll.
2. **Make the token.** Vercel › your avatar › **Account Settings › Tokens** › **Create Token**. Name `frrata-studio-poll`,
   **Scope: frrata-sites** (the team, not your personal account), **Expiration: No expiration** (or the longest offered; put
   the renewal in the calendar). Copy it once; never paste it into chat.
3. **Store it.** Vercel › team premabnrj-dots-projects › project **frata** › Settings › Environment Variables › **Add**:
   `FRRATA_SITES_VERCEL_TOKEN`, **Production** only, **Sensitive** on. Save.
4. **Redeploy** production (Deployments › the latest Production deployment › Redeploy) so the new variable is read.
5. **Check:** the next Studio build turns from "Building" to the preview within about a minute of Vercel's READY; the
   cron's answer (`/api/cron/studio`, in the function logs' JSON) shows `buildsPolled` and `buildsReady` above 0.

### Studio credits — Frrata's own Razorpay before the first real sale (C1, plan `docs/plans/2026-11-22-c1-credits.md`)
Partners buy credits and the Studio seat from Frrata's own Razorpay account (the one merchant billing uses). Until each
step is done, buying on Production refuses with "Payments aren't set up yet" or takes nothing it can't account for.
1. **Migrations first.** 0163, 0164 and 0165 are applied to production (`scripts/prod-migrate.mjs`) BEFORE the push that
   ships the code: the route stores refund and dispute events from that push on, and 0140's routing would mark them
   done unread.
2. **The billing webhook's events.** Razorpay Dashboard (Frrata's account, Live mode) → Accounts & Settings → Webhooks →
   the hook to `https://frata.vercel.app/api/webhooks/billing` (secret `RAZORPAY_BILLING_WEBHOOK_SECRET`). Tick
   `payment.captured`, `payment.failed`, `token.confirmed`, `token.cancelled`, `token.rejected`, `token.paused`, and
   for C1 also **`refund.processed`, `payment.dispute.created`, `payment.dispute.lost`**. Without the last three a
   chargeback never claws credits back. Then confirm one test-mode event reaches `billing_events` (Production had none
   on 2026-11-22).
3. **Recurring payments on.** The Studio seat pays by UPI AutoPay or a card mandate: Razorpay's Recurring Payments must be
   enabled on the account (Dashboard → Subscriptions / Recurring, or ask Razorpay support).
4. **Card types off.** Dashboard → Payment Methods: turn off Amex, Diners and international cards. The 2.99× price
   multiple holds only at the 2% domestic fee (unit-economics review 2026-11-23).
5. **The day's dollar rate.** Studio's credits are priced from a rate Frrata staff type (owner, 2026-11-22; 2026-11-24:
   "exchange rate, I'll enter quite often, i'll type": type it every day or two; the rule is `frata-unit-economics` § The
   dollar rate). The writer exists (`src/lib/admin/fx-rate.ts`, audited) but no Admin screen calls it yet (A1a); a rate older than 4 days stops
   every Studio turn. Needed before V3 starts turns, not for buying.
