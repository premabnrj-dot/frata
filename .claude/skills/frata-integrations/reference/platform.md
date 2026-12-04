# frata-integrations — Domains, video, infrastructure, Vercel and GitHub

Part of `frata-integrations` (SKILL.md holds the dating rule and the rules for every connector). Each fact keeps its checked date and tag; older than 90 days or [S]/[U] before you build on it → `integration-researcher`. Moved here unchanged (practices plan G4).

## Contents

- Domains
- Mux
- Infrastructure usage
- Vercel platform
- GitHub (Studio's site repositories)

## Domains (Vercel for Platforms) — checked 2026-11-08 (research `docs/research/2026-11-08-shop-addresses.md`)

- Wildcard `*.frrata.shop` needs Vercel nameservers or `_acme-challenge` NS delegation (DNS-01); the apex and www are
  added separately; one level per certificate [V, Vercel docs 2026-09-16/18]. The registrar does not matter, the
  nameservers do (frrata.shop bought at Hostinger 2026-11-08 → NS `ns1/ns2.vercel-dns.com`).
- Vercel prices (2026-11-08): frrata.shop $2.99 then $38.39/yr; frrata.com $12.03/yr; .shop is not free-with-Pro [V].
- API: `POST /v10/projects/{id}/domains` (redirect, 301/302/307/308), `POST /v9/…/{d}/verify`, `DELETE /v9/…/{d}`,
  `GET /v6/domains/{d}/config` → misconfigured, recommendedIPv4/CNAME by rank [V, REST reference read 2026-11-08].
  409 = on another Vercel project / not allowed.
- `_vercel` TXT only when another Vercel account uses the domain; a new value on re-add. Frrata adds its own TXT proof.
- A record and www CNAME values are per project (76.76.21.21 or 216.198.79.1; `*.vercel-dns-017.com`); no IPv6;
  www recommended as primary [V 2026-09-18].
- Domains a project: Hobby 50, Pro "Unlimited" (soft 100,000) [V, plans/hobby 2026-09-14, limits 2026-09-16,
  multi-tenant limits 2026-09-08]; whether the wildcard, apex, www and vercel.app count toward the 50 [U]. REST limits
  name no plan: domain add/update/remove 100/60 s, verify 100/60 s, project domains read 500/60 s, DNS config 500/60 s
  [V limits 2026-09-16; "same on Hobby" U]. Conflict: multi-tenant limits says add 100/h, verify 50/h, remove 100/h per
  team [V 2026-09-08] — size batches to the per-hour numbers until Vercel confirms (checked 2026-11-09).
- Hobby cron (`crons`, now "a legacy feature"): 100 a project, once a day, ±59 min; more frequent fails the deploy [V,
  cron-jobs/usage-and-pricing 2026-07-15]. **Schedules** (public beta 2026-11-05, `schedules` in vercel.json): Hobby at
  most every 15 min, jitter always 15; 100 static a deployment; 500 dynamic creations and 5,000 runs (scheduled +
  manual) a billing period, then runs skipped; "limits may change" [V, schedules/limits + configuration; changelog
  2026-11-05]. Too-frequent on deploy [U].
- Hobby is "non-commercial personal use only"; "requesting or processing payment from visitors" is commercial [V,
  fair-use-guidelines 2026-09-14]. **The first live payment on any shop needs Pro.**
- Let's Encrypt, HTTP-01, "wait 5 to 10 minutes"; CAA must allow letsencrypt.org; proxies break issuance [V].
- The middleware sees the custom host unchanged [V 2025-12-13].
- `secure.<host>` (checked 2026-11-16): one domain and one HTTP-01 certificate each (a wildcard covers one level) [V
  working-with-ssl 2026-09-16]; explicit `POST` certs 30/h, automatic issuance's share of it U [V limits 2026-09-16]. Its DNS
  record must match the host's own (A for an apex, the same project CNAME for www) or WebKit may cap its cookies at 7 days
  (CNAME cloaking) [V rule webkit.org/tracking-prevention undated; U applied to frames].
- Public Suffix List (checked 2026-11-16): Vercel advises it for tenant domains (myshopify.com, vercel.app, github.io are on
  it). PRs "MUST use the automated template" (README notice 2026-05-06; a template-check workflow since 2026-07-22):
  organisation, reason, distinct users in thousands ("a minimum of 2000 - 3000"), `_psl` TXT with the PR URL kept for good,
  ≥ 2 years on the registration kept, abuse contact, role email answered ≤ 30 days [V template, last commit 2026-07-22]. No
  SLA, rate-limit-only reasons declined [U, wiki 2025-05-23]. Pickup: Firefox in-tree every few days (latest 2026-11-15) then
  the trains [V commits; U weeks]; Chromium refreshes irregularly (2025-11-07, 2026-03-16, 2026-09-18) [V commits; U to
  stable]; Safari: no current source [U]. Let's Encrypt: 50 a registered domain per 7 days (refill 1 per 202 min) by the PSL,
  renewals exempt [V LE 2026-08-05].
- Domain Connect live at GoDaddy, Cloudflare, IONOS; not Hostinger, BigRock, Namecheap [V-undated].
- Shopify: A 23.227.38.65 + www CNAME shops.myshopify.com; two myshopify names in all, the old one redirects
  [V-undated]. Squarespace unlinks after 15 days without its verify record [V 2026-10-28].

## Mux (video) — checked 2026-11-09, signed playback 2026-11-10 (integration-researcher; Mux doc pages carry no date: [V-undated] = read that day)

- **Account**: one Frrata-owned Mux org; an environment per tier (development, production), each with its own assets,
  tokens, signing keys and webhooks; a token works only in its environment; only an org admin creates tokens; Mux keeps a
  hash, a lost secret is gone. Mux Video Read+Write to create uploads/assets; System write for webhooks/signing keys
  [V-undated, core/make-api-requests + core/mux-fundamentals]. A platform secret in Vercel env (Production only), not a
  tenant credential. Tenancy is our table (asset id → shop); `passthrough` ≤ 255 and `meta.*` may be public: no personal
  data [V-undated, create-asset].
- **Direct upload**: `POST https://api.mux.com/video/v1/uploads` {cors_origin (the console origin), new_asset_settings
  {playback_policies:["public"], video_quality:"basic", static_renditions:[{resolution:"highest"}]}, timeout} — timeout
  default 3600 s, min 60, max 604800 → {id, url, status:"waiting"}; the browser PUTs the file to `url` (resumable; UpChunk,
  chunks in 256 KB multiples) [V-undated, create-direct-upload + upload-files-directly]. Max file size undocumented [U];
  max asset 12 h; no duration cap in the API → check `duration` on ready [V-undated / S].
- **Webhooks**: `mux-signature: t=<unix>,v1=<hex>`, HMAC-SHA256 over `t + "." + raw body` with the endpoint's secret;
  SDK tolerance 5 min; secret returned once at creation; rotation = recreate the webhook [U, no endpoint]; non-2xx retried
  24 h, 5 s per attempt, duplicates even after 2xx, ordering undocumented; per environment [V-undated,
  core/verify-webhook-signatures + listen-for-webhooks + manage-webhooks]. Key on the envelope `id` [U whether stable
  across retries]; after any event GET the asset. Events: video.upload.{created,asset_created,cancelled,errored},
  video.asset.{created,ready,errored,updated,deleted,warning}, video.asset.static_rendition.{created,ready,skipped,
  deleted,errored} [V-undated].
- **Playback**: `static_renditions` is current, `mp4_support` deprecated, never both [V-undated, enable-static-mp4-
  renditions]. Values highest | audio-only | 2160p…270p (no capped-1080p / low); no upscaling; a silent video gets
  highest.mp4, audio-only skipped. MP4 `https://stream.mux.com/{PLAYBACK_ID}/highest.mp4`; HLS `…/{PLAYBACK_ID}.m3u8`
  (native only in Safari/Edge). Poster `https://image.mux.com/{PLAYBACK_ID}/thumbnail.webp?time=&width=&fit_mode=`;
  animated ≤ 10 s, ≤ 640 px. Signed IDs: see Signed playback below.
- **Signed playback (checked 2026-11-10)** [V-undated unless tagged; guides/secure-video-playback, api-reference
  system/signing-keys, stream/streaming, image/thumbnails, prompts/video-paywall (Last updated 2026-11-06)]:
  - Signing key: `POST /system/v1/signing-keys` (or the dashboard) → `data {id, private_key, created_at}`, a 2048-bit RSA
    pair, `private_key` base64 of a PEM; the access token needs System write; one key set per environment; rotate by
    adding a key and deleting the old one after its URLs expire.
  - JWT RS256; claims `sub` playback id, `aud` v|t|g|s|d, `exp` epoch seconds, `kid` IN THE CLAIMS (Mux's Node SDK
    v14 header is only {alg, typ}). No min or max expiry documented [U]; SDK default 7 d, no `iat`; exp ≥ now +
    duration, and an expired URL stops mid-play.
  - MP4 `stream.mux.com/{id}/{rendition name}?token=`, HLS `{id}.m3u8?token=`; the MP4's `aud` is not stated (`v` by
    inference) [U]; one token for both [U]. The file name is the rendition's `name` (`720p.mp4` expected, not shown) [U].
  - Thumbnail: options (time, width, height, fit_mode) are top-level CLAIMS (`aud` t); the URL carries ONLY
    `?token=`, and any other query parameter breaks the signature.
  - A `token=` on a public id fails. An asset can hold several playback ids; a public one plays anywhere, so a signed
    asset keeps none (add the signed id first, then delete the public one). Direct uploads accept
    `playback_policies: ["signed"]`.
  - **A signed MP4 can still be saved while its token is valid.** Mux points to DRM against downloads, and DRM ids
    can't serve static renditions. `controlsList` is not in Mux's docs [U].
  - A new token is a new URL, so no browser-cache hit (the 24 h cache measured 2026-11-09): token life is a cost
    decision (`frata-unit-economics`).
- **Mux Player for Web is in maintenance mode** — Video.js for new work [V-undated, guides/mux-player-web]; ~900 KB
  minified [V, blog 2026-01-21]. Frrata's loops use a plain <video> with no player.
- **Price** (pay as you go, first tier; pricing/video, read 2026-11-09): basic input free; storage basic/plus $0.002400
  (720p) / $0.003000 (1080p) per min per month, basic has a ONE-MONTH MINIMUM; delivery $0.000800 / $0.001000 per min
  after 100,000 free a month (per org), billed at the delivered resolution, buffered segments and MP4 minutes count; MP4
  storage $0.000600 / $0.000750 per rendition-min per month; advanced (sized) rendition prep $0.008000 / $0.010000 per
  min; $20 monthly credit (pay as you go); Launch $20/mo for $100, Scale $500/mo for $1,000, credits reset each cycle
  [V-undated, pricing/video + pricing.md, 2026-11-10]; Free plan up to 10 assets, 100,000 delivery min/month [V,
  changelog video-free-plan 2025-05-01]. Price changes apply to the next bill after notice [V, Terms
  2026-10-12]. Never hard-code a rate.
- **Limits**: per environment + org cap — POST bucket 20, 1/s; others 100, 5/s; 429 + x-ratelimit-* [V, changelog
  2026-06-03 + make-api-requests]. Test assets (`test: true`) free, watermarked, 10 s, deleted after 24 h [V-undated].
- **Delete**: `DELETE /video/v1/assets/{id}` → 204, "all its data"; deleting a playback ID may let a current viewer finish
  [V-undated]. No undo documented [U].
- **Residency**: no region choice, no India [U]; DPA sub-processors AWS (hosting), Cloudflare (delivery) [S, DPA
  2026-10-12 via snippet].
- **Terms** (2026-10-12): licence "non-sublicensable"; no "sublicense, resell"; no letting users permanently download or
  redistribute content [V]. Whether hosting merchants' videos inside Frrata is "resell": [U] — ask Mux in writing
  before launch.
- Alternatives: Cloudflare Stream $5/1,000 min stored, $1/1,000 min delivered [V 2026-10-27]; Bunny Stream from
  $0.005/GB CDN, Asia standard $0.03/GB, $1 minimum [V-undated].
- **`max_resolution_tier` takes only `1080p` | `1440p` | `2160p`** (default 1080p) [V, api-reference create-direct-upload,
  2026-11-09]: a `720p` tier is a 400 on every upload (it reached production that day). 720p is a static rendition size.
- **As built (PV·1, 2026-11-10)**: a product video uploads with no static rendition (basic, timeout 3600) and gets
  its 720p from `POST /video/v1/assets/{id}/static-renditions {resolution: '720p'}` (outbox `mux.rendition.create`) only
  after 6–60 s and a short side ≥ 720 pass; rendition webhooks route by `asset_id`. Unverified on a real Mux account
  until the owner's first product upload.
- **As built (V1, 2026-11-09)**: `src/lib/video/mux.ts` — upload {cors_origin, timeout 900, new_asset_settings {basic,
  public, static_renditions [highest], no tier, passthrough = our videos row id}}; the shop plays highest.mp4 (≤ 1080p).
  **Since TS1b (owner 2026-11-11):** a loop uploads with no MP4 like a product; past the checks it gets a sized rendition
  (`loopMp4`: 720p, or 540p/480p/360p/270p from a smaller source, never larger than it: Mux skips a sized rendition larger
  than its source) by `POST …/static-renditions`, recorded in `videos.mp4`; V1 rows keep `highest`. Prep ≈ $0.008/min
  (≤ 15 s a loop); delivery is billed at the delivered resolution. Unverified on a real Mux account [U].
  **`highest` can't be mixed with sized renditions** (720p, 480p…) [V, guides/enable-static-mp4-renditions, 2026-11-09]: a
  400 in production that day. 720p delivery = a sized rendition alone (paid prep; none from a smaller source); the asset's
  passthrough and upload_id are checked before anything is written; the envelope's `environment.id` must equal
  `MUX_ENVIRONMENT_ID`. Unverified on a real Mux account until the owner's first upload: the upload URL's host
  (no CSP depends on it), where `passthrough` and `upload_id` appear on upload vs asset events (the definer accepts
  either route), the static rendition file's shape (`name: highest.mp4` / `resolution: highest`, `status: ready`), and
  ~~whether a looped MP4's replays are billed again~~ — measured 2026-11-09 on a real 12 s, 1080p, 3.0 MB loop in
  Chromium: 4 replays in 50 s = ONE request (206, bytes=0-), no refetch; Mux serves the MP4 with `cache-control:
  max-age=86400`, so a return visit within a day may cost nothing. Safari/iOS (range requests) not measured [S].

## Infrastructure usage (Admin › Infrastructure) — checked 2026-11-10 (integration-researcher; Mux and Supabase docs undated: V-undated = read that day)

- **Mux Delivery Usage** `GET /video/v1/delivery-usage` (page, limit 100, asset_id, live_stream_id, timeframe[] epoch s):
  per asset `delivered_seconds`, `delivered_seconds_by_resolution` (only non-zero tiers), asset_duration, asset_state;
  only assets > 0 s, sorted by usage; hourly, last 90 days, ending ≥ 12 h ago [V-undated]. Token: Video Read [U].
- **Mux storage** only through Usage Exports `GET /system/v1/usage/exports` (daily UTC CSVs, ready ≥ 08:00 UTC next day,
  not on Free, enabled in the dashboard, system-scoped token); totals ≠ invoice [V-undated, changelog 2026-06-30].
- **No Mux API for the bill, plan or credits** [V absence]. Cost pace = Frrata's estimate from dated rates, labelled.
- **Mux Data**: free for Mux-hosted video; needs `mux-embed` + `env_key` on the page (the shop's plain <video> sends
  none; adding it is a shopper-browser script and viewer data: a DPDP decision). Metrics `/data/v1/metrics/{id}/overall`,
  errors `/data/v1/errors`, Mux Data Read [V-undated].
- **Mux alerts**: email only, ≤ 3 per org, ~hourly, dashboard-set, not on Free, cap nothing; no usage webhook found [U].
- **Supabase Free**: 500 MB DB, 5 GB egress + 5 GB cached, 50,000 MAU, 1 GB storage, 2 projects, paused after 1 week idle;
  over limits → one grace period, then pause / read-only / 402 [V-undated, pricing + billing-faq]. **Pro** from $25, $10
  compute credit (one default-size project), 8 GB disk, 250 GB egress, 100,000 MAU, 100 GB storage; spend cap on by
  default (blocks the item to next cycle; not compute/IPv4/PITR). No threshold alerts; email after exceeding only.
- **Management API**: `/v1/projects/{ref}/analytics/endpoints/usage.api-counts` and `usage.api-requests-count`
  (analytics_usage_read, 30/min); `/v1/organizations/{slug}` → plan; no org usage/egress/MAU/invoice endpoint [V-undated].
- **Scoped personal access tokens** GA 2026-10-06 (the default): per project, read or read-write per permission [V
  changelog]. The dashboard's token: frata only, Usage Analytics Read, Logs Read, Organization Settings Read; never
  Database or Project Settings write.
- **Metrics**: `<ref>.supabase.co/customer/v1/privileged/metrics` needs a secret key (bypasses RLS) → NOT used
  (CLAUDE.md: no service-role key). Use `GET /v1/projects/{ref}/analytics/endpoints/metrics` (analytics_logs_read,
  Prometheus; same series as privileged: U). Beta [V-undated; blog 2025-12-16].
- **Plain SQL**: pg_database_size needs CONNECT; pg_stat_activity nulls other roles' details; pg_stat_statements text
  needs pg_read_all_stats (installed on frata, 2026-11-10) → a definer returning aggregates, not a pg_monitor grant to
  frata_admin (ADR-0007). Max connections / pooler clients: Nano and Micro 60/200, Small 90/400, Medium 120/600, Large
  160/800 [V-undated, compute-and-disk]. frata on 2026-11-10: Free plan, 19 MB, 15/60 connections.
- **Supabase Cron** (pg_cron): every second to yearly; ≤ 8 concurrent, ≤ 10 min a job [V-undated 2026-11-11]. **Available
  on frata on the Free plan** (`pg_available_extensions`, checked 2026-11-11; not installed yet). Free: 2 active projects
  per org counted across all Owners and Admins (paused ones don't count); paused after "too little database activity over a
  week" (app requests count; pg_cron-only writes: U) [V-undated, billing-faq + kb free-project-pausing].
- **statement_timeout**: frata_app and frata_admin carry role-level `statement_timeout=20s, lock_timeout=10s,
  idle_in_transaction_session_timeout=30s` (pg_roles, 2026-11-11). Session `SET` does not work on 6543; role-level via
  Supavisor transaction mode [U, test with pg_sleep] [V-undated timeouts].
- **Vercel billing** `GET /v1/billing/charges`: FOCUS v1.3 JSONL, daily, ≤ 1 year, per team; roles Owner, Member, Developer,
  Security, Billing, Enterprise Viewer (not Pro Viewer); freshness undocumented [V 2026-11-11]. Tokens are Full, Team or
  Project, all read-write (no read-only type); a project token is denied team-level resources, so charges need a team token
  (U until tested) [V access-tokens 2026-09-08]. Least exposure on Pro: a token minted by the team's single Billing-role member.
- **Vercel spend webhook** `budget.reached`: 50/75/100 %, then +100 % steps to 1,000 %; checked "every few minutes";
  `x-vercel-signature` = HMAC-SHA1(raw body), the secret shown once on first save or printed once by `vercel billing budgets
  set --webhook`; Owner or Billing only; no REST endpoint for budgets [V 2026-09-18 / CLI 2026-11-03].

## Vercel platform (functions, firewall) — checked 2026-11-11 (integration-researcher; Vercel pages carry last_updated)

- **Duration** (Fluid): Pro 300 s default, 800 s max, 1800 s beta per function only; the dashboard sets the project default
  (Settings › Functions › Advanced); over the limit → terminated, 504 FUNCTION_INVOCATION_TIMEOUT, streaming time counts
  [V 2026-08-24]. Next 15.5.29: a layout's `maxDuration` passes to the pages under it (nearest wins), **not to route.ts**;
  Server Actions take the page's [V source + nextjs.org 2026-03-13]. vercel.json `functions` globs for App Router pages, and
  precedence between the three settings [U].
- **Bot Protection**: all plans, free, Off/Log/Challenge, **project-wide** (no host scope documented); verified bots skipped
  (googlebot, bingbot, google-storebot, facebookexternalhit = Facebook/Instagram/Messenger previews, razorpay-webhook,
  facebook-webhooks). **WhatsApp, Shiprocket and Mux are not verified** → Bypass custom rules before Challenge [V 2026-09-10;
  WhatsApp failure S, community 2025-12-28].
- **AI Bots**: all plans, free; AI Crawlers and AI Assistants set separately; log/deny (challenge: CLI and API yes, docs no);
  applebot, amazonbot and meta-externalagent are ai_crawler (denying them drops Apple's Spotlight and Siri search) [V].
- **Custom rules**: free, 40 per project on Pro; match host, path, raw_path, route, user_agent, method, header; operators
  eq, pre, suf, sub, re, inc (+ negation); custom rules run before managed rulesets; live in ≤ 300 ms [V 2026-07-29/09-16].
- **On frata (2026-11-11)**: GET/PUT/PATCH `/v1/security/firewall/config` answer 404 "Seawall Config not found" even after Bot Protection (Log) and a custom rule were published in the dashboard; the rules are entered by hand from `ops/firewall.json`. The dashboard's User Agent condition has no regex: use "contains", OR-ed.
- **API**: PUT/PATCH `/v1/security/firewall/config?projectId=`; drafts promoted by `POST …/{configVersion}/activate` (whether
  PUT goes live directly: U, read back `config/active`). Attack Mode `POST /v1/security/attack-mode` (projectId,
  attackModeEnabled, attackModeActiveUntil), immediate, 1/6/24 h; own Functions and Crons pass; unverified callers
  (WhatsApp, Shiprocket, Mux) may be blocked [V 2026-11-11 / 2026-08-11].
- **isbot** 5.2.3 (2026-11-09), Unlicense (not MIT), no dependencies, ≈ 2.6 kB gzip [V registry; S bundlephobia].
- **useReportWebVitals** (Next 15): TTFB, FCP, LCP, FID, CLS, INP; a client component; bundles next/dist/compiled/web-vitals
  (upstream "~3K brotli'd"); a shopper-browser script, so a DPDP note like Mux Data [V 2025-06-16 + source].

- **Project-level routing rules** (checked 2026-11-16; docs 2026-08-11; REST add-a-routing-rule 2026-11-16):
  host/header/cookie/query conditions (equals, contains, regex, exists, negation); one primary action (rewrite incl. external,
  redirect, status) plus modify actions set/append/delete on request and response headers; live "immediately across all
  regions"; before the deployment's routes. The rule body is the @vercel/routing-utils route; vercel.json transforms take key
  objects incl. `ninc` (delete all but a list: an allowlist) [V vercel-json 2026-08-14; U in project rules]. Deleting an
  external upstream's `Set-Cookie` U. External rewrites add x-real-ip, x-forwarded-for, -host, -proto [V rewrites
  2026-08-11]; removable U. No rule-count limit published (forum "100" U); Routes API mutations 60/min, version updates
  20/min [V limits 2026-09-16].
- **Browsers on one address** (checked 2026-11-16): COOP Chrome 83, Safari 15.2 (iOS and iOS WebView mirror), Android
  WebView NOT supported [V MDN BCD]; `same-origin-allow-popups` keeps a window.open reference to an `unsafe-none` popup (OAuth,
  payments) [V MDN 2026-07-12]. Android WebView `window.open` becomes a same-view navigation unless the app enables multiple
  windows [V developer.android.com, undated]. Instagram's in-app engine undocumented by Meta [U]; WhatsApp iOS in-app browser
  in development [S MacRumors 2026-10-20]. WebKit: same-site frames are first-party; 7-day deletion only for JS-made cookies
  and storage; CNAME-cloaked cookies capped at 7 days (top-navigation over-cap fixed in Safari 27.2, 2026-10-26) [V].
- **Protection Bypass for Automation** (checked 2026-12-01, V2a 1·9; Vercel docs through Context7:
  `deployment-protection/methods-to-bypass-deployment-protection/protection-bypass-automation`, `…/automated-agent-access`,
  `environment-variables/system-environment-variables`, REST `projects/update-protection-bypass-for-automation`; pages undated
  in that index: V-undated = read that day): a per-project secret generated in Deployment Protection settings, sent as the
  header **`x-vercel-protection-bypass: <secret>`** (or the same-named query parameter, which Frrata never uses: it would put
  the secret in a URL); optional `x-vercel-set-bypass-cookie: true` for browsers (not used: the gate is a server) [V-undated].
  A right secret answers 200, a wrong or absent one 401 [V-undated, password-protection page's curl check]. **The secret is
  also a System Environment Variable, `VERCEL_AUTOMATION_BYPASS_SECRET`, "available at both build and runtime"** [V-undated],
  and the REST update takes `update: { secret, isEnvVar, note }` [V-undated]: so a site's own code (agent-written, built in
  that project) can read it whenever system variables are exposed to the deployment. Whether `isEnvVar: false` or "Automatically
  expose System Environment Variables" off keeps it out of the build and the functions is [U] → spike 1·0 (the plan's 1·9
  constraint). Whether Vercel strips the request's `x-vercel-protection-bypass` header before the site's own function runs is
  also [U] (security MED-1, 2026-12-01) → spike 1·0's echo test; if it reaches the function, Frrata does not set the secret
  (share links, 1b) unless the owner accepts in writing. Frrata holds the secrets as a per-project map
  (`FRRATA_SITES_BYPASS_SECRET`, `{"prj_…": "<secret>"}`, never one shared value), rotated at go-live.

## Reading vendors' bills by API — checked 2026-11-23 (`integration-researcher`; plan `docs/specs/2026-11-23-costs-autofill.md`)

- **Supabase** [V-undated, supabase/supabase docs repo, master, read 2026-11-23; the live api.supabase.com spec could not be read]: no organisation-level
  invoice, billing or cost endpoint in the Management API spec (only `/v1/projects/{ref}/billing/addons`); usage endpoints return request counts,
  not money. Invoices are on the organisation's billing page and by email, **in USD, card only**; fixed fees for the current cycle in advance plus
  usage for the previous cycle in arrears, the cycle starting on the organisation's creation day. Pro $25 a month with $10 of Compute Credits; spend cap
  is Pro only. Tax only where Supabase is registered to collect it; GST invoices for India: not stated [U].
- **Vercel** [not re-read 2026-11-23: vercel.com did not resolve in the research session; the lines in § Infrastructure usage stand]: no source
  found that the sum of `/v1/billing/charges` equals the invoice (platform fee, credit, on-demand, tax), for its latency, or for an invoice list API [U].
- **A USD charge on an Indian card** [U]: no current primary source found for the forex markup, GST on it or its timing; read the issuing bank's
  current MITC before booking the rupee figure from an estimate. The recorded rupees are therefore always the card statement's.


## GitHub (Studio's site repositories, the session App) — checked 2026-12-01 (V2a 1·5; docs.github.com did not resolve in the session, so read from GitHub's own sources: `github/rest-api-description` `descriptions/api.github.com/api.github.com.json` (main, info 1.1.4) and `github/docs` content on main, both fetched from raw.githubusercontent.com that day)
Client: `src/lib/studio/github.ts`; fake: `e2e/fakes/github.mjs`. Nothing here was run against the real API (no key in the build session).
- **Vercel blocks a commit by no team member** [observed 2026-12-04 on frrata-sites, Pro]: "The deployment was blocked because the commit email … could not be matched to a GitHub account." A Git-connected Vercel team builds a private repository's commit only if its author is a GitHub account linked to a team member. Studio's `Frrata Studio <studio@noreply.frrata.shop>` was refused; stopgap `STUDIO_COMMIT_AUTHOR` (a member's GitHub noreply address); the lasting answer is Frrata starting each build through Vercel's API.
- **App JWT** [V, github/docs `generating-a-json-web-token-jwt-for-a-github-app.md`]: signed `RS256`; claims `iat` (GitHub advises 60 s in the
  past for clock drift), `exp` "no more than 10 minutes into the future", `iss` the App's **client ID or App ID, client ID recommended**;
  sent as `Authorization: Bearer <jwt>`. Frrata: `iat = now − 60`, `exp = now + 540`, `iss` = client ID.
- **Installation token** [V, REST description `apps/create-installation-access-token`]: `POST /app/installations/{id}/access_tokens` with the
  JWT; body `repository_ids` (or `repositories` by name, up to 500) and `permissions` (e.g. `contents: read|write`); without them the token
  gets every repository and permission the installation has; it can never exceed them. Answers 201 with `token`, `expires_at`, `permissions`,
  `repository_selection`, `repositories`; 401/403/404/422 otherwise. **Tokens expire one hour after creation**; an expired one is a 401.
  **Since 2026-04-27 GitHub is rolling out a stateless token format `ghs_<APPID>_<JWT>`: never assume 40 characters** (Frrata accepts
  `ghs_` + up to 2,048 safe characters).
- **Revoke** [V, `apps/revoke-installation-access-token`]: `DELETE /installation/token` with the token itself; 204.
- **Whether the answer's `permissions` lists `metadata: read` beside the contents asked** [U]: GitHub Apps hold metadata read always; the client
  accepts it and nothing else beyond the permission asked. Confirm on the first real mint (spike 1·0, item 2).
- **Git Data API** [V, REST description `git/*`]: `GET /repos/{o}/{r}/git/ref/heads/<branch>` (404 when missing); `GET …/git/commits/{sha}`
  (`tree.sha`, `parents`); `POST …/git/blobs` (`content`, `encoding` `utf-8`|`base64`); `POST …/git/trees` (`base_tree` + entries `path`,
  `mode` one of 100644/100755/040000/160000/120000, `type`, `sha`; a null `sha` deletes; deleting a missing path is an error; without
  `base_tree` every other file is deleted); `POST …/git/commits` (`message`, `tree`, `parents`, optional `author`/`committer` with `name`,
  `email`, `date` — the date fixed makes a retry the same SHA); `POST …/git/refs` (`ref: refs/heads/…`; not on an empty repository);
  `PATCH …/git/refs/heads/<branch>` (`sha`, `force` default false = fast-forward only; 422 otherwise).
- **A recursive tree** [V, REST description `git/get-tree`, read 2026-12-01 from raw.githubusercontent.com]: `GET …/git/trees/{tree_sha}?recursive=1`
  answers `sha`, `tree` (each `path`, `mode`, `type`, `sha`, `size`) and `truncated`; past 100,000 entries or 7 MB it is truncated. Frrata
  (V2a 1·6 mount check, 1·7 push diff, `GitReader.files`) refuses a truncated list and more than 5,000 files.
- **Versions** [V, github/docs, its REST config file]: api.github.com serves `2022-11-28` and `2026-03-10`; a request without
  `X-GitHub-Api-Version` gets the default. Frrata pins `2022-11-28` (the description read above). Moving to `2026-03-10` needs its
  breaking-changes page read first (not read: the page's data file did not load).
- **Still to confirm with the real App (spike 1·0)**: that a contents-read token mounted in Managed Agents cannot push (item 2); whether Vercel
  builds a commit whose author is `COMMIT_IDENTITY` (`Frrata Studio <studio@noreply.frrata.shop>`, not a GitHub or Vercel user) on a
  private repository in a Pro team.

### The `deployment_status` webhook (V2a 1·8) — checked 2026-12-01 (`github/rest-api-description` main, info 1.1.4, `x-webhooks.deployment-status-created`; `github/docs` main `webhook-events-and-payloads.md`, `validating-webhook-deliveries.md`, `best-practices-for-using-webhooks.md`, `redelivering-webhooks.md`, `data/reusables/webhooks/payload_cap.md`; raw.githubusercontent.com that day)
Route: `src/app/api/webhooks/github/route.ts`; checks: `src/lib/sites/webhook.ts`; processing: `src/lib/sites/deployment-events.ts`; fixture
`src/lib/sites/__tests__/deployment-status-fixture.ts` (the documented shape, **to be replaced by the Fleet App's first real delivery at spike 1·0**).
- **Signature** [V, validating-webhook-deliveries]: `X-Hub-Signature-256: sha256=<hex>`, HMAC-SHA256 of the body with the webhook's secret;
  compare in constant time (`timingSafeEqual`). GitHub's test vector: secret `It's a Secret to Everybody`, body `Hello, World!` →
  `757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17` (in `webhook.test.ts`). `X-Hub-Signature` (SHA-1) is legacy; never read.
- **Headers** [V, webhook-events-and-payloads]: `X-GitHub-Event` (the event name; a new App webhook first sends `ping`), `X-GitHub-Delivery` (a
  GUID, **the same on a redelivery**), `X-GitHub-Hook-ID`, `X-GitHub-Hook-Installation-Target-Type`/`-ID`, `User-Agent: GitHub-Hookshot/…`.
  Frrata keys on `deployment_status.id` from the signed body, never the delivery header.
- **The payload** [V, REST description]: action `created`; required `deployment_status`, `deployment`, `repository`, `sender`; `installation`
  (`id`, `node_id`) when sent to an App. `deployment` requires `id` (integer), `sha`, `ref`, `environment`, `original_environment`, `creator`,
  `task`, `payload`, …; `deployment_status` requires `id` (integer), `state`, `environment`, `target_url`, `creator`, …; `environment_url` and
  `log_url` optional. `repository.id` int64, `repository.owner.login`.
- **States** [V]: the REST status enum is `error`, `failure`, `inactive`, `pending`, `success`, `queued`, `in_progress`; **no webhook is sent for
  `inactive`**. How a cancelled Vercel build reports is NOT documented [U]: spike 1·0.
- **Size** [V, payload_cap]: payloads are capped at 25 MB (larger ones are not delivered). The documented shape is about 13 kB; Frrata caps
  the body at 64 kB [U until 1·0 measures a real one].
- **Delivery** [V, best practices; redelivering]: answer 2XX within **10 seconds** (else a failed delivery); **GitHub does not automatically
  redeliver failed deliveries** (manual redelivery for the past few days only), so the drain must finish what after() did not.
- **What only a real delivery from the Fleet App confirms (spike 1·0)** [U]: Vercel's creator login (`vercel[bot]`), the environment name
  ("Preview" or "Preview – <project>"), whether a `dpl_` id appears anywhere, the `environment_url` host, the installation id carried
  (185265402), the real size.

### Vercel's `repository_dispatch` (V2a 1·8b) — checked 2026-12-04 (vercel.com/docs/git/vercel-for-github, last_updated 2026-09-17, § Repository dispatch events and § Migrating from `deployment_status`; vercel/repository-dispatch on main (the package repository-dispatch: types, data/common and data/deployment, README); docs.github.com webhook-events-and-payloads § repository_dispatch; one real deployment read through the Vercel connector)
Route: `src/app/api/webhooks/github/route.ts` (the same App, secret, cap and `FrrataGit` check); checks: `vercelDispatchDelivery` in
`src/lib/sites/webhook.ts`; store `app_site_dispatch_store` (drizzle/0212); fixture `src/lib/sites/__tests__/repository-dispatch-fixture.ts`.
- **Observed 2026-12-04** [V, frrata-sites]: a READY preview (`dpl_6EoUqhN7CBvY3mYG2pfpScCaJ6iU`) made no GitHub Deployment and the Fleet App's
  Recent Deliveries showed nothing: Vercel no longer creates GitHub Deployments for the team's projects, so `deployment_status` (1·8) never comes.
- **What Vercel sends** [V, vercel-for-github]: "Vercel sends `repository_dispatch` events to GitHub when the status of your deployment
  changes", for preview and production. Event types (`action` in the webhook): `vercel.deployment.{ready, success, error, canceled, ignored,
  skipped, pending, failed, promoted}` (the docs' list; `types.ts` has no `ready`). Frrata acts on pending, success, ready, error, failed and
  canceled; the rest are answered 200 and dropped. `deployment_status` is a per-project toggle (Project › Settings › Git) Vercel advises
  migrating away from.
- **`client_payload`** [V, vercel/repository-dispatch data]: every event `project {id, name}`, `environment` (string; "production" in the
  README's example, so a preview reads `preview` [U until a real delivery]), `git {ref, sha, shortSha}`; a status event adds `url` (the
  README shows `https://…vercel.app`), `id` (`dpl_…`), `alias[]`, `state {type, detail?}`; **an error event adds `error?` and `state` only:
  no `id`, no `url`** (so Frrata keys an error or failed event on the project and commit).
- **Who receives it** [V, docs.github.com]: "This event occurs when a GitHub App sends a POST request to /repos/{owner}/{repo}/dispatches";
  availability **`app`**; "To subscribe to this event, a GitHub App must have at least read-level access for the Contents repository
  permission". The payload's `action` is the dispatch's `event_type`; `branch` and `client_payload` are required. So the Frrata fleet App needs
  Contents: Read-only and the "Repository dispatch" event.
- **One real deployment's `meta`** [V, Vercel connector 2026-12-04]: `githubCommitSha`, `githubCommitRef`, `githubOrg` (`FrrataGit`), `githubRepo`
  (`site-d70576bf`, the project's name too), `githubCommitMessage`; `url` is a host without a scheme
  (`site-d70576bf-q4ryv4bws-frrata-sites.vercel.app`); `target` null for a preview. The definer accepts a dispatch URL with or without `https://`.
- **To confirm from the first real dispatch** [U]: the sender login (`vercel[bot]`, as the deployment creator was pinned in 1·8), the preview's
  `environment` value, the installation id carried (185265402), the URL's form.
- **Vercel's own account webhooks** (team › Settings › Webhooks; `x-vercel-signature` = hex HMAC-SHA1 of the raw body with the webhook's
  secret; body `{type, id, createdAt, payload: {team.id, project.id, target, deployment {id, url, meta}}}`; 30 s timeout, retried for 24 h)
  [V, vercel.com/docs/webhooks/webhooks-api, 2026-12-04]: the cleaner door, but not available to frrata-sites while its Pro plan is in trial
  (owner, 2026-12-04). Revisit when the trial ends.

### Polling Vercel for a preview's state (V2a 1·8c) — checked 2026-12-04 (observed on frrata-sites; vercel.com/docs/rest-api § List deployments)
Connector: `src/lib/sites/vercel-builds.ts`; poll `src/lib/sites/build-poll.ts`; definers drizzle/0213.
- **Observed 2026-12-04** [V, frrata-sites]: after 1·8b's App changes, a pushed `studio/<session>` commit in `FrrataGit/site-d70576bf` built
  READY in ~30 s, and the Fleet App's Recent Deliveries showed **no `deployment_status` and no `repository_dispatch`** at all. Neither
  webhook can be relied on for frrata-sites; account webhooks wait for the end of the Pro trial. So Frrata polls.
- **The read** [S, vercel.com REST docs; recheck against the first real answer]: `GET https://api.vercel.com/v6/deployments?projectId=<prj_…>&teamId=team_UX6jhs3fgQllUYDB5zss13eE&sha=<40 hex>&limit=5`,
  `Authorization: Bearer <token>` (a token scoped to the frrata-sites team). Answer `{ deployments: [{ uid: 'dpl_…', url: '<host>' (no scheme),
  state / readyState: QUEUED | INITIALIZING | BUILDING | READY | ERROR | CANCELED (BLOCKED, DELETED also exist), target: null | 'preview' |
  'production', created (ms), meta: { githubCommitSha, githubCommitRef, … } }] }`. Frrata takes the newest entry with this sha, this branch and a
  preview target, its `readyState` else `state`; a `url` not a `*.vercel.app` host is dropped. Whether the `sha` filter is honoured server-side
  is [U]: the meta check makes the answer right either way.
