import 'server-only'

// =============================================================================
// FILE: src/lib/env.ts
//
// THE ONE PLACE a server secret is read. `scripts/check-config.mjs` fails any
// other `process.env.X` outside its owner module, and any name missing from
// .env.example. Public values (NEXT_PUBLIC_*) live in src/lib/public-env.ts.
//
// SECRETS are read through `secret()`: on Vercel, in Production only (previews off production, spec 2026-11-12;
// src/domains/infra/stage.ts). check:config fails a variable read here without it unless it is listed there as plain
// configuration.
// =============================================================================

import { secretsAllowed } from '@/domains/infra/stage'

/** True where secrets are read: Production on Vercel, or anywhere off Vercel. */
export const SECRETS_ALLOWED = secretsAllowed(process.env.VERCEL, process.env.VERCEL_ENV)
function secret(value: string | undefined): string { return SECRETS_ALLOWED ? value ?? '' : '' }

export const DATABASE_URL = secret(process.env.DATABASE_URL)
/** Storefront API previews (SA1b, ADR-0018 § 12): the key that signs a preview token, base64 of 32 random bytes or more
 *  (`openssl rand -base64 32`). Production only, Sensitive. Unset or shorter: previews are refused and the console's
 *  Preview on website is hidden; everything else works. Changing it ends every live token (they last 10 minutes). */
export const STOREFRONT_PREVIEW_KEY: Buffer | null = (() => {
  const b = Buffer.from(secret(process.env.STOREFRONT_PREVIEW_SECRET), 'base64')
  return b.length >= 32 ? b : null
})()
/** Trials (TR1): the key of the one-trial-per-business HMACs (src/lib/trials/claims.ts). Production only. Without it a
 *  sign-up gets no trial (fail closed). Never change it once set: earlier claims would no longer match (bump
 *  TRIAL_CLAIM_KEY_VERSION with a new key instead). */
export const TRIAL_CLAIM_SECRET = secret(process.env.TRIAL_CLAIM_SECRET)
/** frata_admin — cross-tenant (ADR-0007). Set for Production only; previews say "not connected". */
export const ADMIN_DATABASE_URL = secret(process.env.ADMIN_DATABASE_URL)
/** The analytics database (A·2, its own Supabase project), as frata_app: the visit beacon's inserts and the console's
 *  Traffic reads (both from A2·2). Production only. */
export const ANALYTICS_DATABASE_URL = secret(process.env.ANALYTICS_DATABASE_URL)
/** The analytics database as frata_admin (speed plan 2026-11-29 0·5; tenancy review H3): Admin › Speed's one read,
 *  admin_perf() (drizzle-analytics/0007), run only from src/lib/admin/speed.ts. Production only, Sensitive. Unset: the
 *  page says real-user numbers aren't connected. */
export const ANALYTICS_ADMIN_DATABASE_URL = secret(process.env.ANALYTICS_ADMIN_DATABASE_URL)
/** The deployment every speed row carries (Vercel's system variable): before and after a deploy. Read like a secret only
 *  so a preview, which writes no speed rows, carries none. */
export const DEPLOYMENT_SHA = secret(process.env.VERCEL_GIT_COMMIT_SHA)
/** frata_builder (T1c, ADR-0015; owner 2026-11-15, question 7): a partner's Builder reads the catalogue through its own
 *  login, which holds column grants on eight catalogue tables and nothing else. Production only; without it a Builder's
 *  pages say so ("Builder access isn’t set up yet") and read nothing (fail closed). */
export const DATABASE_URL_BUILDER = secret(process.env.DATABASE_URL_BUILDER)
/** Counting visits on (A·2): '1' mounts the beacon on shop pages and opens /api/shop/e; anything else, the route answers
 *  404 before reading a byte (security review 2026-11-11 HIGH-1). Production only, set by the owner after the Firewall
 *  rate rule on /api/shop/e and the privacy sentence. */
export const ANALYTICS_INGEST_ON = secret(process.env.ANALYTICS_INGEST_ON) === '1'
/** The sign-in checked on our side (speed plan 1·3, owner call 2): ON unless set to `off`, `false` or `0` (any case). On, the session token is
 *  verified locally (getClaims, against the project's published ES256 key; the owner confirmed it is the current one,
 *  2026-11-29) and Supabase Auth is not asked. `off` is the rollback, kept one release: Supabase's getUser() is asked as
 *  well, the path before 1·3. Whether the session is live is the database's answer either way (app_access_for_v2).
 *  Production only (elsewhere on Vercel it reads as unset: on). */
export const AUTH_LOCAL_CLAIMS = !['off', 'false', '0'].includes(secret(process.env.AUTH_LOCAL_CLAIMS).trim().toLowerCase())
/** withTenant sends the shop's setting without waiting for its answer (speed plan 1·7b, src/lib/db/tenant.ts): `on`
 *  saves two round trips a tenant transaction. OFF unless set to `on`: proved on Postgres, not yet through Supavisor's
 *  transaction mode (frata-gotchas row 29); the owner sets it after a watched check in Production (docs/setup.md). Production only. */
export const DB_PIPELINE_TENANT = secret(process.env.DB_PIPELINE_TENANT) === 'on'
/** Encrypts each shop's Razorpay secrets and signs order links (src/lib/crypto/secret-box.ts). Production only.
 *  Changing it makes saved Razorpay secrets unreadable: those shops must reconnect. */
export const PAYMENT_KEYS_SECRET = secret(process.env.PAYMENT_KEYS_SECRET)
/** Razorpay's API base. Unset in Vercel (the real API); set only by the local end-to-end test to its stand-in. */
export const RAZORPAY_API_BASE = process.env.RAZORPAY_API_BASE || 'https://api.razorpay.com'
/** Vercel Blob store frata-blob (ADR-0005): product photos and logos. Set by connecting the store in Vercel. */
export const BLOB_READ_WRITE_TOKEN = secret(process.env.BLOB_READ_WRITE_TOKEN)

/** Messages (WhatsApp, docs/specs/2026-11-07-communication.md). Frrata's Meta app secret: signs every webhook and
 *  exchanges a merchant's signup code. Production only. */
export const META_APP_SECRET = secret(process.env.META_APP_SECRET)
/** The string Meta echoes back when the webhook URL is added in the app dashboard. Any random value. */
export const WA_VERIFY_TOKEN = secret(process.env.WA_VERIFY_TOKEN)
/** Graph API base. Unset in Vercel (the real one); set only by the local end-to-end test to its stand-in. */
export const META_GRAPH_BASE = process.env.META_GRAPH_BASE || 'https://graph.facebook.com'
/** Frrata's OWN WhatsApp number (not a merchant's) for sign-up codes (trials TR1; frata-integrations § Sign-up code).
 *  These three and TRIAL_CLAIM_SECRET set = the WhatsApp code step is on at /start; any unset = off (sign-up uses the verified email only). */
export const FRRATA_WA_PHONE_NUMBER_ID = secret(process.env.FRRATA_WA_PHONE_NUMBER_ID)
export const FRRATA_WA_TOKEN = secret(process.env.FRRATA_WA_TOKEN)
/** The approved copy-code authentication template's name and language. */
export const FRRATA_WA_SIGNUP_TEMPLATE = process.env.FRRATA_WA_SIGNUP_TEMPLATE ?? ''
export const FRRATA_WA_TEMPLATE_LANG = process.env.FRRATA_WA_TEMPLATE_LANG || 'en'

/** Frrata as the supplier on its own invoices (billing B2). FRRATA_GSTIN unset = test mode: invoices go out in a TEST
 *  series, printed "not a tax invoice". All four are set together, with the CA, before real billing. */
/** EkCode (ADR-0009, P1): its own WhatsApp number and Meta app (in EkCode's own portfolio, ADR-0010), and two key rings
 *  ("id:secret,id:secret", newest first; rotate by putting a new entry in front — never by replacing one). All of
 *  them set (and NEXT_PUBLIC_EKCODE_HOST) = EkCode can be switched on; any unset = the button never shows. */
export const EKCODE_WA_PHONE_NUMBER_ID = secret(process.env.EKCODE_WA_PHONE_NUMBER_ID)
export const EKCODE_WA_TOKEN = secret(process.env.EKCODE_WA_TOKEN)
export const EKCODE_WA_AUTH_TEMPLATE = process.env.EKCODE_WA_AUTH_TEMPLATE ?? ''
export const EKCODE_WA_TEMPLATE_LANG = process.env.EKCODE_WA_TEMPLATE_LANG || 'en'
export const EKCODE_WA_VERIFY_TOKEN = secret(process.env.EKCODE_WA_VERIFY_TOKEN)
export const EKCODE_META_APP_SECRET = secret(process.env.EKCODE_META_APP_SECRET)
export const EKCODE_PHONE_PEPPERS = secret(process.env.EKCODE_PHONE_PEPPERS)
export const EKCODE_SEAL_KEYS = secret(process.env.EKCODE_SEAL_KEYS)

export const FRRATA_GSTIN = process.env.FRRATA_GSTIN ?? ''
export const FRRATA_LEGAL_NAME = process.env.FRRATA_LEGAL_NAME ?? ''
export const FRRATA_ADDRESS = process.env.FRRATA_ADDRESS ?? ''
export const FRRATA_SAC = process.env.FRRATA_SAC ?? ''
/** '1' lets Admin issue a month in test mode: on test databases (e2e, int tests), and on Production only while the
 *  billing key is a test key (owner's temporary testing switch, 2026-11-15; seller.ts testIssueAllowed). Remove it
 *  before going live: a test-mode issue freezes that month's drafts and their orders' fees for good. */
export const BILLING_TEST_ISSUE = secret(process.env.BILLING_TEST_ISSUE)

/** Frrata's OWN Razorpay account, for billing merchants (billing B3; plan finding 15): Production only, Sensitive, read
 *  only by src/lib/billing/gateway.ts. Never a shop's keys. The webhook secret has a previous value during a rotation. */
export const RAZORPAY_BILLING_KEY_ID = secret(process.env.RAZORPAY_BILLING_KEY_ID)
export const RAZORPAY_BILLING_KEY_SECRET = secret(process.env.RAZORPAY_BILLING_KEY_SECRET)
export const RAZORPAY_BILLING_WEBHOOK_SECRET = secret(process.env.RAZORPAY_BILLING_WEBHOOK_SECRET)
export const RAZORPAY_BILLING_WEBHOOK_SECRET_PREVIOUS = secret(process.env.RAZORPAY_BILLING_WEBHOOK_SECRET_PREVIOUS)

/** False on a fresh Vercel project with no variables yet: pages say so instead of crashing. */
export const isDatabaseConfigured = () => DATABASE_URL !== ''
export const isAdminDatabaseConfigured = () => ADMIN_DATABASE_URL !== ''
export const isAnalyticsConfigured = () => ANALYTICS_DATABASE_URL !== ''
export const isAnalyticsAdminConfigured = () => ANALYTICS_ADMIN_DATABASE_URL !== ''
export const isBuilderDatabaseConfigured = () => DATABASE_URL_BUILDER !== ''
export const isCountingVisits = () => ANALYTICS_INGEST_ON && isAnalyticsConfigured()
/** frata-blob's id (store_…): pins which Blob host a photo may come from. Set by connecting the store. */
export const BLOB_STORE_ID = secret(process.env.BLOB_STORE_ID)
export const isBlobConfigured = () => BLOB_READ_WRITE_TOKEN !== '' && BLOB_STORE_ID !== ''
export const isPaymentsConfigured = () => PAYMENT_KEYS_SECRET !== ''
/** Tokens are sealed with PAYMENT_KEYS_SECRET's key family, so Messages needs it too. */
export const isMessagesConfigured = () => META_APP_SECRET !== '' && PAYMENT_KEYS_SECRET !== ''

/** Test only: the e2e stack (e2e/stack.mjs) sets 1 so /console/fixtures/ui answers. Never set in Vercel. */
export const E2E_FIXTURES = process.env.E2E_FIXTURES === '1'

/** GST filing from Frrata (GST app G2): which GSP carries the calls. Unset = filing is off (the GST page offers the files
 *  for the CA only). "fake" = the in-process stand-in (src/lib/gst/gsp.ts), refused in Production. No real GSP is
 *  wired until one is contracted and counsel has opined on the ECO question (plan 2026-11-09 § 5b). */
export const GSP_PROVIDER = process.env.GSP_PROVIDER ?? ''
export const VERCEL_ENV = process.env.VERCEL_ENV ?? ''

// ── Own domains (shop addresses D2·4, D2·5) ──
/** Vercel's API token (Production only, Sensitive) and the project it manages domains on. Unset: own domains are off. */
export const VERCEL_API_TOKEN = secret(process.env.VERCEL_API_TOKEN)
export const VERCEL_PROJECT_ID = process.env.VERCEL_PROJECT_ID ?? ''
export const VERCEL_TEAM_ID = process.env.VERCEL_TEAM_ID ?? ''
/** A local fake for e2e only: honoured off Vercel and only on 127.0.0.1 (src/lib/connectors/vercel). */
export const VERCEL_API_BASE = process.env.VERCEL_API_BASE ?? ''
/** Admin › Infrastructure (plan 2026-11-11 I·1): a TEAM token minted by the team's Billing-role member (or a Developer),
 *  Production only, Sensitive, 90-day expiry. It reads /v1/billing/charges; the puller refuses it if it can read the
 *  project's env (security review HIGH-1). Never the domains token above. Unset: the Vercel tab says what connects it. */
export const VERCEL_BILLING_TOKEN = secret(process.env.VERCEL_BILLING_TOKEN)
export const isVercelBillingConfigured = () => VERCEL_BILLING_TOKEN !== '' && VERCEL_TEAM_ID !== '' && VERCEL_PROJECT_ID !== ''
/** Admin › Speed (speed plan 2026-11-29 0·8; security review M9): a TEAM token with observability read only, Production
 *  only, Sensitive, its own name (never the billing or the domains token). The hourly pull refuses it if it can read the
 *  project's env, as the billing pull does. Unset: Admin › Speed says Vercel isn't connected. */
export const VERCEL_OBSERVABILITY_TOKEN = secret(process.env.VERCEL_OBSERVABILITY_TOKEN)
export const isVercelObservabilityConfigured = () => VERCEL_OBSERVABILITY_TOKEN !== '' && VERCEL_TEAM_ID !== '' && VERCEL_PROJECT_ID !== ''
/** DNS-over-HTTPS fakes for e2e (both resolvers, same rule): honoured off Vercel and only on 127.0.0.1. */
export const DOH_BASE = process.env.DOH_BASE ?? ''
/** How many hosts the Vercel project may hold (Hobby 50, Pro 100,000 soft): claims stop 4 below it. */
export const DOMAIN_CAPACITY = Number(process.env.DOMAIN_CAPACITY || 50)
export const isOwnDomainsConfigured = () => VERCEL_API_TOKEN !== '' && VERCEL_PROJECT_ID !== ''
/** Mux video (V1, docs/plans/2026-11-09-video-v1.md): Production only (never Preview while previews share the
 *  database). The token pair is Basic auth; the webhook secret signs Mux's events, the PREVIOUS one is accepted while
 *  a new webhook replaces the old (rotation = recreate). MUX_ENVIRONMENT_ID is the environment the token belongs to
 *  (not a secret): every video row records it, and an event from another environment is refused. */
export const MUX_TOKEN_ID = secret(process.env.MUX_TOKEN_ID)
export const MUX_TOKEN_SECRET = secret(process.env.MUX_TOKEN_SECRET)
export const MUX_WEBHOOK_SECRET = secret(process.env.MUX_WEBHOOK_SECRET)
export const MUX_WEBHOOK_SECRET_PREVIOUS = secret(process.env.MUX_WEBHOOK_SECRET_PREVIOUS)
export const MUX_ENVIRONMENT_ID = process.env.MUX_ENVIRONMENT_ID ?? ''
/** e2e only (the fake Mux): in Production only Mux's own hosts are used, whatever these say (security review L6). */
/** Test only: the e2e stack's stand-in media store (e2e/fakes/blob.mjs), where a file Frrata's server writes (a cleaned SVG
 *  logo, its PNG rendition) goes in the local run. Only beside E2E_FIXTURES, never on Vercel, digits only. */
export const E2E_BLOB_PORT = E2E_FIXTURES && VERCEL_ENV === '' && /^\d{2,5}$/.test(process.env.E2E_BLOB_PORT ?? '') ? process.env.E2E_BLOB_PORT! : ''
export const MUX_API_BASE = VERCEL_ENV === 'production' ? 'https://api.mux.com' : process.env.MUX_API_BASE || 'https://api.mux.com'
export const MUX_STREAM_BASE = VERCEL_ENV === 'production' ? 'https://stream.mux.com' : process.env.MUX_STREAM_BASE || 'https://stream.mux.com'
export const MUX_IMAGE_BASE = VERCEL_ENV === 'production' ? 'https://image.mux.com' : process.env.MUX_IMAGE_BASE || 'https://image.mux.com'
/** Email (ADR-0011, docs/setup.md § Email): Amazon SES in ap-south-1, reached through Vercel OIDC (no stored key).
 *  SES_ROLE_ARN: the role the production deployment assumes. SES_ACCOUNT_ID: for the identity and set ARNs. The
 *  configuration sets: one for shops' mail, one for Frrata's notices. SES_SNS_TOPIC_ARN: the only topic whose events
 *  are accepted. EMAIL_SHOP_DOMAIN: shops send as <slug>@this (frratamail.app). EMAIL_NOTICES_FROM: Frrata's notices
 *  sender ("Frrata <notices@notify.…>"); unset = notices stay in the console. SEND_EMAIL_HOOK_SECRET: Supabase's Send
 *  Email Hook ("v1,whsec_…"). EMAIL_KEYS: the ring for suppression hashes and email link tokens ("e1:<secret>"). */
export const SES_ROLE_ARN = secret(process.env.SES_ROLE_ARN)
export const SES_ACCOUNT_ID = process.env.SES_ACCOUNT_ID ?? ''
export const SES_CONFIG_SHOPS = process.env.SES_CONFIG_SHOPS || 'shops'
export const SES_CONFIG_NOTICES = process.env.SES_CONFIG_NOTICES || 'notices'
export const SES_SNS_TOPIC_ARN = process.env.SES_SNS_TOPIC_ARN ?? ''
export const EMAIL_SHOP_DOMAIN = process.env.EMAIL_SHOP_DOMAIN ?? ''
export const EMAIL_NOTICES_FROM = process.env.EMAIL_NOTICES_FROM ?? ''
export const SEND_EMAIL_HOOK_SECRET = secret(process.env.SEND_EMAIL_HOOK_SECRET)
export const EMAIL_KEYS = secret(process.env.EMAIL_KEYS)
/** e2e only (the fake SES/STS): honoured off Vercel and only on 127.0.0.1 (fakeBase); SES_TEST_KEY "id:secret" replaces
 *  OIDC there. On Vercel neither is ever read: the endpoints are AWS's and the credentials come from the role. */
export const SES_API_BASE = process.env.SES_API_BASE ?? ''
export const SES_TEST_KEY = secret(process.env.SES_TEST_KEY)
export const SES_SNS_TEST_CERT = secret(process.env.SES_SNS_TEST_CERT)
export const isEmailConfigured = () => /^arn:aws:iam::\d{12}:role\/[\w+=,.@\/-]{1,128}$/.test(SES_ROLE_ARN) && /^\d{12}$/.test(SES_ACCOUNT_ID) && EMAIL_KEYS !== ''
/** Admin › Infrastructure (plan 2026-11-11 I·1): an optional separate READ-ONLY Mux token (Video Read only) for delivery
 *  usage. Unset, the video token above is used for this GET (owner 2026-11-11: both live in the same Vercel env, so a
 *  second token would add no separation). Neither set: the Mux tab says what connects it. */
export const MUX_READ_TOKEN_ID = secret(process.env.MUX_READ_TOKEN_ID)
export const MUX_READ_TOKEN_SECRET = secret(process.env.MUX_READ_TOKEN_SECRET)
export const muxUsageToken = () => MUX_READ_TOKEN_ID && MUX_READ_TOKEN_SECRET ? { id: MUX_READ_TOKEN_ID, secret: MUX_READ_TOKEN_SECRET } : MUX_TOKEN_ID && MUX_TOKEN_SECRET ? { id: MUX_TOKEN_ID, secret: MUX_TOKEN_SECRET } : null
export const isMuxUsageConfigured = () => muxUsageToken() !== null
export const isVideoConfigured = () => MUX_TOKEN_ID !== '' && MUX_TOKEN_SECRET !== '' && MUX_WEBHOOK_SECRET !== '' && /^[A-Za-z0-9_-]{1,40}$/.test(MUX_ENVIRONMENT_ID)
// Studio's agent (V3a, plan docs/plans/2026-11-22-v3a-runtime.md R3; owner, 2026-11-22): the app's one Anthropic key,
// Production only, Sensitive; never ANTHROPIC_API_KEY (the SDK would read that on its own). Read here, used only by
// src/lib/studio/client.ts. Unset, isStudioConfigured() is false and every turn refuses. STUDIO_OPEN is the switch
// (`staff`, `partners`, or anything else: off), read through secret() so a preview never opens Studio. The agent and
// environment ids come from `ant apply` (frata-studio-eval or the owner). STUDIO_ANTHROPIC_BASE is the local fake only:
// refused on Vercel. `partners` (V3b K6: partner people who are not Frrata staff, behind the database's own switch too)
// is refused, so Studio is off, unless STUDIO_ANTHROPIC_WORKSPACE says the key is the `studio` workspace's (the owner
// sets it with that key; a marker, never the key) and the runner's own login (DATABASE_URL_STUDIO_CRON) is set.
export const STUDIO_ANTHROPIC_KEY = secret(process.env.STUDIO_ANTHROPIC_KEY)
export const STUDIO_ANTHROPIC_WORKSPACE = secret(process.env.STUDIO_ANTHROPIC_WORKSPACE)
/** Studio's runner (the cron's ids-only lists, V3b K6 row 2): its own login, frata_studio_cron. */
export const DATABASE_URL_STUDIO_CRON = secret(process.env.DATABASE_URL_STUDIO_CRON)
const studioAsked = secret(process.env.STUDIO_OPEN)
export const STUDIO_OPEN: 'off' | 'staff' | 'partners' = studioAsked === 'staff' ? 'staff'
  : studioAsked === 'partners' && STUDIO_ANTHROPIC_WORKSPACE === 'studio' && DATABASE_URL_STUDIO_CRON !== '' ? 'partners' : 'off'
/** Studio is open (to staff, or to partners). */
export const studioOpen = () => STUDIO_OPEN !== 'off'
export const STUDIO_AGENT_ID = process.env.STUDIO_AGENT_ID ?? ''
export const STUDIO_AGENT_VERSION = Number(process.env.STUDIO_AGENT_VERSION ?? '') || 0
export const STUDIO_ENVIRONMENT_ID = process.env.STUDIO_ENVIRONMENT_ID ?? ''
export const STUDIO_ANTHROPIC_BASE = process.env.VERCEL ? '' : process.env.STUDIO_ANTHROPIC_BASE ?? ''
/** The Frrata session GitHub App's private key (V2a 1·5; plan 2026-11-24 § Accounts and ids): PEM, Production only,
 *  Sensitive. Read only by src/lib/studio/github.ts (check:studio), which mints one-repository, contents-only tokens.
 *  Unset: no repository token is minted (isGitHubConfigured() false). */
export const GITHUB_SESSION_APP_PRIVATE_KEY = secret(process.env.GITHUB_SESSION_APP_PRIVATE_KEY)
/** Local fake only (e2e/fakes/github.mjs): honoured off Vercel and only on 127.0.0.1 (fakeBase); on Vercel, always
 *  api.github.com. */
export const GITHUB_API_BASE = process.env.GITHUB_API_BASE ?? ''
/** Who Studio's commits name (owner, 2026-12-04, a stopgap until Frrata starts each build itself): the sites team's
 *  Vercel builds only a commit whose author is a GitHub account on that team. `Name <email>`, e.g. a GitHub noreply
 *  address `<id>+<login>@users.noreply.github.com`. Not secret. Unset or malformed: COMMIT_IDENTITY's default. */
export const STUDIO_COMMIT_AUTHOR = process.env.STUDIO_COMMIT_AUTHOR ?? ''
/** The Frrata fleet GitHub App's webhook secret (V2a 1·8; plan 2026-11-24 § Accounts and ids): the HMAC key of every
 *  `deployment_status` delivery to /api/webhooks/github. Production only, Sensitive; the owner puts the same value in
 *  the Fleet App's settings and in Vercel, never in chat. Unset: the route refuses every delivery (503). */
export const GITHUB_WEBHOOK_SECRET = secret(process.env.GITHUB_WEBHOOK_SECRET)
/** frrata-sites' Protection Bypass for Automation secrets (V2a 1·9; plan 2026-11-24 Q4, Deviations row 5; security
 *  MED-1): JSON `{"prj_…": "<secret>"}`, one Vercel project per site and one unique secret per project, never one shared
 *  value (parseBypassSecrets refuses a shared or malformed map whole). The gate sends a row's own project's secret as
 *  `x-vercel-protection-bypass` only to that row's `site-<8>-…-<team slug>.vercel.app` host. Set only if spike 1·0 shows
 *  the header never reaches the deployment's own code (else previews are checked another way, 1b), rotated at go-live.
 *  Production only, Sensitive, server only; read only by src/lib/sites/gate.ts (check:studio). Never in a browser, a log
 *  or a check result. Unset: no preview is checked (no verdict written). */
export const FRRATA_SITES_BYPASS_SECRET = secret(process.env.FRRATA_SITES_BYPASS_SECRET)
/** A Vercel access token scoped to the frrata-sites team (V2a 1·8c, drizzle/0213): the per-minute Studio cron reads a
 *  pushed preview's state with it (GET /v6/deployments), because neither GitHub's deployment_status nor Vercel's
 *  repository_dispatch reaches the Fleet App (observed 2026-12-04). Read only by src/lib/sites/vercel-builds.ts.
 *  Production only, Sensitive; never logged. Unset: nothing is polled. */
export const FRRATA_SITES_VERCEL_TOKEN = secret(process.env.FRRATA_SITES_VERCEL_TOKEN)
export const isStudioConfigured = () => STUDIO_ANTHROPIC_KEY !== '' && DATABASE_URL_STUDIO_CRON !== '' && /^agent_\w+$/.test(STUDIO_AGENT_ID) && STUDIO_AGENT_VERSION > 0 && /^env_\w+$/.test(STUDIO_ENVIRONMENT_ID)
