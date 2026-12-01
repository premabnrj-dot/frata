# Frrata speed research (as of 2026-11-29)

Rule applied: every fact below is from a page I opened in full, and the date beside it is the page's own `lastUpdated` / `last_updated`, the repo's latest commit, or a release date. Where a page showed no date, or only an older one, the point is marked **UNVERIFIED (no current source found)**. Repo file contents were read from the `main` branch today (2026-11-29). "Take:" lines and the Recommendations section are my inference and are marked as such.

---
## 1. How strong open-source repos get speed

### vercel/commerce (Next.js Commerce): archived, do not copy
- GitHub README (read 2026-11-29): "This repository is archived and the template is deprecated"; development moved to `vercel/shop`. https://github.com/vercel/commerce
- `next.config.ts`: `experimental: { ppr: true, inlineCss: true, useCache: true }`, images `avif` + `webp`. `package.json`: next `15.6.0-canary.60`, react 19.0.0. This is the Next 15 canary PPR model. Next 16 removed `experimental.ppr` (Next 16 upgrade guide, 2026-11-18). https://raw.githubusercontent.com/vercel/commerce/main/next.config.ts
- README says it uses RSC, Server Actions, Suspense and `useOptimistic`.
- Take: it is the old pattern (canary PPR + `use cache`). Read it for ideas only.

### vercel/shop (the successor; most relevant)
- Repo: latest commit "Release template 2026.11.4", 2026-11-24 (commits atom). https://github.com/vercel/shop
- `next.config.ts` (read today): `cacheComponents: true`, `partialPrefetching: true`, `reactCompiler: true`, `images.minimumCacheTTL: 31536000`, `deviceSizes: [1320, 1920]`, `imageSizes: []`. https://raw.githubusercontent.com/vercel/shop/main/next.config.ts
- README: "Partial prerendering with tagged caches invalidated by Shopify webhooks"; Next.js 16 + React Compiler; optional Speed Insights via an `enable-analytics` skill.
- `AGENTS.md` rules (https://raw.githubusercontent.com/vercel/shop/main/AGENTS.md):
  - "Shopify fetches, Next.js caches": uncached `fetch*` operations wrapped in cached `get*` functions; pages call `get*`.
  - "Carts never use Server Actions, public caches, or cache-tag invalidation."
  - "Push request-time reads into the smallest Suspense boundary, with a fallback that matches the resolved geometry".
  - "do not opt out with `export const instant = false`".
  - Skeleton fallbacks with `aria-busy="true"`, "not `loading.tsx`".
  - "Link … never `next/link`; it prefetches on intent" (a custom Link).
- `proxy.ts`: handles customer auth only for account paths and `/api/cart`. It has no CSP or nonce logic. Auth sits in the proxy plus per-customer reads, not in a root layout. https://raw.githubusercontent.com/vercel/shop/main/proxy.ts
- Take: this is the reference for a PPR shell + tagged `use cache` + Suspense skeletons + hover-intent prefetch. It sets no nonce, which is why PPR works for it.

### next-forge (haydenbleasel/next-forge)
- Latest commit 2026-05-28 (atom). `apps/app/package.json`: next `16.1.6`, react `19.2.4`, `@sentry/nextjs ^10.42.0`. README: Clerk auth, PostHog, Sentry, BetterStack uptime. https://github.com/haydenbleasel/next-forge
- `apps/app/next.config.ts` wraps `withToolbar(withLogging(config))`, `withSentry` only on Vercel, and a bundle analyzer. `cacheComponents` and PPR are not set in this file; the shared `@repo/next-config` was not read, so the shared default is **UNVERIFIED**.
- README mentions no caching.
- Take: it is a monorepo starter for observability and tooling, not an instant-navigation reference. Copy its Sentry + bundle-analyzer wiring, nothing about speed.

### dub.co (dubinc/dub)
- Latest commit 2026-10-26 (atom). `apps/web/package.json`: next `15.5.8`, react `19.1.3`, `swr ^2.1.5`, `@upstash/redis`, `@vercel/edge-config`, `@vercel/functions ^3.4.3`, `@planetscale/database`, Prisma 6.19.1. https://raw.githubusercontent.com/dubinc/dub/main/apps/web/package.json
- `next.config.js`: only `optimizePackageImports` and `serverActions.bodySizeLimit`. No `ppr`, `staleTimes` or `reactCompiler`. https://raw.githubusercontent.com/dubinc/dub/main/apps/web/next.config.js
- The dashboard layout `app/app.dub.co/(dashboard)/[slug]/layout.tsx` renders `<WorkspaceAuth>`, a `"use client"` component. It calls the `useWorkspace()` SWR hook and runs `notFound()` or a redirect on error. https://raw.githubusercontent.com/dubinc/dub/main/apps/web/app/app.dub.co/(dashboard)/%5Bslug%5D/auth.tsx
- `lib/swr/use-workspace.ts` uses `useSWR('/api/workspaces/${slug}', fetcher, { dedupingInterval: 60000 })`.
- Take: a client-rendered console. Navigation is instant because the shell is static and data comes from SWR with a 60s dedupe. Auth is checked in a client component against an API. The security check is at the API, not the page.

### cal.com (calcom/cal.com)
- Latest commit 2026-11-13 (atom). `apps/web/package.json`: next `16.4.3`, react `18.2.0`, `@tanstack/react-query 5.17.19`, tRPC through the workspace package. `next.config.ts`: `turbopack: {}`, `optimizePackageImports: ["@calcom/ui"]`, a long-cache header for `/icons/sprite.svg`. No `cacheComponents`, `ppr` or `reactCompiler`. https://raw.githubusercontent.com/calcom/cal.com/main/apps/web/next.config.ts
- Take: React Query + tRPC client cache on Next 16 with no cache components. Another client-cache console. I did not read its layout or auth code, so auth placement is **UNVERIFIED**.

### Medusa Next.js storefront (medusajs/nextjs-starter-medusa)
- Latest commits 2026-04-23 ("add deprecation note") and 2026-04-09 (atom); the note's content was not read. `package.json`: next `15.3.9`, react `19.0.5`. `next.config.js` has no `experimental`, `ppr` or `cacheComponents`. https://github.com/medusajs/nextjs-starter-medusa
- `src/lib/data/products.ts` caches through `fetch` with `next: { ...getCacheOptions("products") }` and `cache: "force-cache"`. It does not use `"use cache"`. A comment says it fetches 100 products into the Next cache, then sorts and paginates in memory.
- Take: the old fetch-cache-with-tags model on Next 15. The repo carries a deprecation note and is no longer a pattern to copy.

### Shopify Hydrogen
- Latest commit 2026-11-28 (atom). The README says the core is framework-independent and the starter uses React Router, deployed to Oxygen. https://github.com/Shopify/hydrogen
- Caching doc (page has **no date**; the repo is active): `CacheShort()` = `public, max-age=1, stale-while-revalidate=9`; `CacheLong()` = `max-age=3600, stale-while-revalidate=82800`; `CacheNone()` = `no-store`. Default sub-request = `max-age=1, swr=86399`. Customer Account API data is never cached; customer routes need `no-store` or `private`. https://shopify.dev/docs/storefronts/headless/hydrogen/caching
- Take: stale-while-revalidate on every upstream call, with cache strategy chosen per query (short, long, none).

### Others
- No Next.js 16 Commerce-style repo besides `vercel/shop` was opened. A "well-known Next.js app with instant navigation" other than `vercel/shop` and Dub: **no current source found**.

---
## 2. Next.js, current state

### Versions
- Next.js 16 stable: 2025-10-21 (https://nextjs.org/blog/next-16). That is over 12 months old, so I use it only for what shipped when. The current-behaviour facts below come from docs pages dated 2026-03 to 2026-11.
- Later minors exist: `eslint-config-next@16.4.0` is referenced and cal.com runs 16.4.3 (upgrade guide 2026-11-18; cal.com `package.json` read today).

### Cache Components / PPR / `use cache`
- Docs (`lastUpdated: 2026-11-18): `cacheComponents: true` makes Partial Prerendering the default rendering model. Static shell = prerendered static parts, `use cache` results, and Suspense fallbacks. Runtime data (`cookies()`, `headers()`, `params`, `searchParams`) and uncached fetches must sit under `<Suspense>`. https://nextjs.org/docs/app/getting-started/caching
- `use cache` is in-memory per instance by default, and "doesn't persist across serverless requests". `use cache: remote` is durable but only pays off at a high hit rate. `use cache: private` caches in the browser only.
- All cache stores are scoped to one deployment; a new deploy starts empty. The same page says this is because the cache key includes the build id.
- Vercel Runtime Cache page (2026-08-28): "`use cache: remote` in Next.js 16 … Not [readable] today" after a new deployment; use `getCache` or `fetch` + `force-cache` for entries that must survive deploys. Next.js is working on it. https://vercel.com/docs/runtime-cache
- New in 2026: `partialPrefetching: true` (set it explicitly; leaving it unset logs a warning). Docs say both features "will be enabled everywhere in the next major release". The docs also describe an `instant` segment export, dev-time instant-navigation validation, a Navigation Inspector and `@next/playwright` `instant()` for CI (2026-11-18). https://nextjs.org/docs/app/guides/instant-navigation
- Next 16 removed `experimental.ppr` and `experimental_ppr`. The guide says "If you are using PPR today, stay in the current Next.js 15 canary" (2026-11-18). https://nextjs.org/docs/app/guides/upgrading/version-16

### PPR / cacheComponents with a nonce-based CSP
- Next.js CSP guide (`lastUpdated: 2026-03-20): "Partial Prerendering (PPR) is incompatible with nonce-based CSP since static shell scripts won't have access to the nonce." Nonces need dynamic rendering, and "Static optimization and ISR are disabled" when you use them. https://nextjs.org/docs/app/guides/content-security-policy
- The same page offers an **experimental** hash-based alternative: `experimental.sri: { algorithm: 'sha256' }` keeps static generation and a strict CSP (`script-src 'self'`). Limits: experimental, App Router only, "Cannot handle dynamically generated scripts".
- The page does not say whether SRI works together with `cacheComponents`; I found no source that does. **UNVERIFIED**.
- Implication (my inference): a nonce CSP and a PPR shell on the same route conflict. Storefront pages (no nonce) can use PPR or ISR. Signed-in pages that must keep the nonce cannot use a prerendered shell. To prerender the console shell you would have to move that surface to SRI hashes (experimental) or relax CSP there.

### Link prefetch, `loading.tsx`, `staleTimes`
- Prefetching guide (2026-11-18), the "without Cache Components" model: static page = prefetched in full, 5 min client TTL; dynamic page = **not prefetched unless it has `loading.js`**; with `loading.js` the prefetch covers "layout to first loading boundary", client TTL off by default. Automatic prefetch runs only in production. https://nextjs.org/docs/app/guides/prefetching
- A dynamic route with no `loading.tsx` waits for the server on click. With `loading.tsx` the click swaps in the fallback at once (the instant-navigation guide describes the same fallback mechanism, 2026-11-18).
- `staleTimes` (page 2026-03-03, still experimental): `dynamic` default 0 s since v15.0.0 (was 30 s), `static` default 5 min. Setting `dynamic: 30` caches visited dynamic pages for 30 s. Shared layouts are not refetched. https://nextjs.org/docs/app/api-reference/config/next-config-js/staleTimes
- Next 16 router rewrite (blog 2025-10-21, upgrade guide 2026-11-18): layout deduplication (a shared layout downloads once), incremental prefetching (only uncached parts), cancels prefetch on leaving the viewport, hover/re-entry priority. "You may see more individual prefetch requests … much lower total transfer sizes". No code change needed.
- With `partialPrefetching`, a `<Link>` prefetches one shared App Shell per route; `prefetch={true}` adds per-link prefetch of URL-dependent cached content "at the cost of a server invocation per prefetchable link" (adopting guide 2026-10-06; caching page 2026-11-18). The App Shell carries cached content with `stale` of at least 5 minutes (so not the `seconds` preset). `use cache: private` content also needs `stale` >= 5 min to land in the shell.

### Turbopack, React Compiler, `useOptimistic`
- Turbopack is stable and the default for `next dev` and `next build` in 16 (blog 2025-10-21: "2-5x faster production builds", up to 10x faster Fast Refresh; its own adoption figures were ">50% of dev sessions and 20% of production builds" at that date). Filesystem caching is on by default for dev and build per the upgrade guide (2026-11-18). If the project has a custom `webpack` config, `next build` **fails** under Turbopack: use `--turbopack`, port the config, or keep `--webpack`. https://nextjs.org/docs/app/guides/upgrading/version-16
- React Compiler: stable in 16 as `reactCompiler: true`, not on by default, needs `babel-plugin-react-compiler`, and "compile times … will be higher" (upgrade guide 2026-11-18). `vercel/shop` enables it (read today). The compiler speeds client re-renders only; it does not touch server latency.
- `useOptimistic`: React reference (no date on the page, **UNVERIFIED** as to date) says the setter must be called inside an Action/`startTransition`, otherwise the value flashes. `vercel/commerce` README lists it. https://react.dev/reference/react/useOptimistic
- `after()` is stable since 15.1.0, runs on Vercel through `waitUntil`, and cannot read `cookies()`/`headers()` inside a Server Component callback; read them first and close over the values (docs 2026-09-16). https://nextjs.org/docs/app/api-reference/functions/after

### What 15 -> 16 changes (from the upgrade guide, 2026-11-18)
Speed-relevant:
- Router rewrite (layout dedupe, incremental prefetch) comes free.
- Turbopack default, FS cache default.
- Cache Components/PPR opt-in via `cacheComponents` (and `partialPrefetching`); `experimental.ppr` gone.
- `revalidateTag(tag)` single-argument is deprecated (type error). Use `revalidateTag(tag, 'max')` for stale-while-revalidate, `updateTag` (Server Actions only) for read-your-writes, `refresh()` for uncached data.
- `images.minimumCacheTTL` default 60 s -> 4 h; `images.qualities` default -> `[75]`; `imageSizes` loses 16; local images with query strings need `localPatterns`; `maximumRedirects` 3; local IP blocked.
- `next build` no longer prints `size` and `First Load JS`.

Breaking changes to plan for:
- Node >= 20.9, TypeScript >= 5.1, browsers Chrome/Edge/Firefox 111+, Safari 16.4+.
- `params`, `searchParams`, `cookies()`, `headers()`, `draftMode()` must be awaited; sync access removed. Codemod `next-async-request-api`.
- `middleware.ts` -> `proxy.ts` (Node runtime only; `middleware.ts` kept for Edge but deprecated). Auth/CSP/host-routing logic in `src/middleware.ts` must move.
- Parallel-route slots need `default.js`.
- `next lint` removed; ESLint flat config; AMP, `serverRuntimeConfig`/`publicRuntimeConfig` removed.
- Custom webpack config + default Turbopack build fails (see above).
- Scroll behaviour: Next no longer overrides `scroll-behavior: smooth` unless `data-scroll-behavior="smooth"` is set.

---
## 3. Vercel

Date notes: the pricing page (https://vercel.com/pricing) has **no date**; its rows are used below and cross-checked against dated docs pages where one exists.

### Plans: what changes speed
| Item | Hobby | Pro | Enterprise |
|---|---|---|---|
| Base price | $0 | $20/mo (pricing page, undated) | custom |
| Fluid compute default (new projects since 2025-04-23) | on | on | on |
| Function memory/CPU | 2 GB / 1 vCPU fixed | Standard 2 GB / 1 vCPU (default) or Performance 4 GB / 2 vCPU, set in dashboard (not vercel.json) | same as Pro |
| Max duration | 300 s | default 300 s, max 800 s (1800 s beta) | same |
| Multi-region functions | no | up to 3 | all |
| Multi-region failover | no | no | **yes** |
| Observability retention (free) | 12 h | 1 day | 3 days |
| Runtime logs | 1 h | 1 day | 3 days |
| Drains | no | yes | yes (audit-log drains Enterprise only) |
| Skew Protection | no | yes (default max age 12 h) | yes (1 day) |
Sources: fluid-compute page (2026-08-24), memory page (2026-07-15), Observability Plus page (2026-07-06), drains page (2026-09-01), skew-protection page (2026-09-16).

### Fluid compute and active-CPU pricing
- Billing is Active CPU (billed only while code runs; paused during I/O), Provisioned Memory (billed for the instance lifetime, including I/O waits) and Invocations. Source: usage-and-pricing page, 2026-06-16. https://vercel.com/docs/functions/usage-and-pricing
- **bom1 (Mumbai): $0.140 per Active CPU-hour, $0.0116 per GB-hour of memory.** For comparison: iad1/cle1/pdx1 $0.128 and $0.0106; sin1 $0.160 and $0.0133. Invocations $0.60 per 1M (Pro). Hobby included: 4 CPU-hours, 360 GB-hours, 1M invocations. Pro bills on demand against a monthly credit; the credit's size is not on the pages I read (**UNVERIFIED**).
- Bytecode caching (Node 20+) cuts cold starts; first request after deploy is uncached; production only. In-function concurrency lets one instance serve several requests. Automatic pre-warming on production. Fluid page 2026-08-24. https://vercel.com/docs/fluid-compute
- Impact for Frrata: a larger 4 GB / 2 vCPU "Performance" size is a Pro dashboard switch; it increases provisioned memory cost while a request is in flight, and may shorten active CPU for CPU-bound SSR (memory page 2026-07-15).

### Regions and failover
- bom1 = AWS ap-south-1 (regions page, 2026-08-11). Functions should run in the same region as the database (same page). Frrata's bom1 + Supabase ap-south-1 are the same AWS region. https://vercel.com/docs/regions
- Automatic failover to another AZ in the same region applies to all; cross-region function failover is Enterprise only (fluid page 2026-08-24; regions page).
- Measured bom1 <-> Supabase ap-south-1 latency: **no current source found** (UNVERIFIED). Measure it in the app (see section 5).

### Speed Insights
- Free on all plans: Real Experience Score only, 10,000 events over a rolling 30 days shared across the team; collection pauses at least 14 days if you reach the limit. Plus: $10 per project per month on Pro + $0.65 per 10,000 events, no included events; adds all Core Web Vitals (FCP, LCP, INP, CLS, TTFB), breakdowns (country, element selector), 30-day range on Pro / 90 on Enterprise, and **Drains**. Page 2026-09-23. https://vercel.com/docs/speed-insights/limits-and-pricing
- Dashboard shows P75 by default, can add P90/P95/P99; "soft navigation" filter for Next.js/Chromium; TTFB not captured on soft navigations (page 2026-09-01). https://vercel.com/docs/speed-insights
- Drain format JSON or NDJSON over HTTPS or S3; fields include `metricType` (`CLS, LCP, FID, FCP, TTFB, INP`), `value`, `path`, `route`, `country`, `deviceType`, `connectionSpeed`, `deploymentId`, `attribution`; basic sampling rate configurable (page 2026-09-01). https://vercel.com/docs/drains/reference/speed-insights
- No REST API for reading Speed Insights data was found on the pages I read; drains are the export path (**API read access UNVERIFIED**).
- `@vercel/speed-insights` has a `sampleRate` option (limits page 2026-09-23).

### Web Analytics
- Pricing page (undated): Hobby 50K events/mo; Pro $3 per 100K events; Web Analytics Plus $10/mo on Pro, included on Enterprise. Web Analytics drains exist (JSON/NDJSON; drains page 2026-09-01).

### Observability and Observability Plus
- Observability is free on all plans. Observability Plus: **$1.20 per 1M events**, 30-day retention, Query + notebooks, latency (p75) per function with breakdown by path/route, ISR duration/revalidation data, runtime logs 30 days (max 14-day selection window). Enabled by default for Pro teams created or upgraded on/after 2026-04-03; can be excluded per project. Page 2026-07-06. https://vercel.com/docs/observability/observability-plus
- Note: the Plus table says "Latency (p75)". A p95 or p99 per route is **not** stated on the pages I read (UNVERIFIED). Speed Insights offers P90/P95/P99 for client metrics only.
- CLI: `vercel metrics schema` lists metrics; `vercel logs requests --query 'httpStatus:500' --json` (Observability page 2026-09-10). https://vercel.com/docs/observability

### Drains (logs / traces / Speed Insights / analytics)
- Drains available on Pro and Enterprise. Cost: **$0.50 per GB** (uncompressed JSON size). Pricing page: Drains volume $0.50 per GB on Pro. https://vercel.com/docs/drains
- Formats: logs JSON/NDJSON; traces JSON or Protobuf over OTLP/HTTP (OTLP/gRPC not supported); Speed Insights and Web Analytics JSON/NDJSON. Destinations: custom HTTPS endpoint (batches up to 1 MB, optional `x-vercel-signature` check), Amazon S3, native integrations (Dash0, Braintrust). Sampling rules per environment and path prefix for logs and traces (using-drains, 2026-09-17). https://vercel.com/docs/drains/using-drains

### Global Config (formerly Edge Config), Runtime Cache, ISR
- Global Config (was Edge Config; page 2026-08-17): all plans; reads "typically less than a millisecond"; vercel.com/docs p50 0.34 ms, p99 1.50 ms. Pricing page (undated): 100K reads/mo on Hobby, $3 per 1M reads on Pro, $1 per 100 writes. https://vercel.com/docs/global-config
- Runtime Cache (page 2026-08-28): regional, ephemeral, per project on Pro; reads $0.40-$0.64 per 1M, writes $4.00-$6.40 per 1M (8 KB units); item max 2 MB; revalidation rate limit 200 calls/s per team on Pro. From 2026-10-30 new teams use Runtime Cache for Next `fetch` caching and `unstable_cache` (Data Cache being merged).
- ISR (page 2026-08-11): CDN reads/writes free; durable ISR cache is in the function region, charged per 8 KB unit; pricing page (undated): $0.40 per 1M reads, $4 per 1M writes (from-prices; Hobby 1M / 200K included). Unchanged content causes no write unit. https://vercel.com/docs/incremental-static-regeneration/limits-and-pricing

### Images
- Page 2026-11-12: transformations $0.05-$0.0812 per 1K, cache reads $0.40-$0.64 per 1M, cache writes $4.00-$6.40 per 1M; Hobby 5K / 300K / 100K included. Sources it optimises: JPEG, PNG, WebP, AVIF; max 8192 px; transformed image max 10 MB. Output formats configured through Next `images.formats` (vercel/commerce and vercel/shop configs show `avif`/`webp`). https://vercel.com/docs/image-optimization/limits-and-pricing

### Skew Protection
- Enterprise and Pro (page 2026-09-16). Next.js sends `?dpl=` or `x-deployment-id` on framework requests (assets, RSC navigations, Server Actions, prefetches). Default max age 12 h on Pro. Hard (document) navigations always get the latest deployment. Enabled by default on projects created after 2024-11-19. https://vercel.com/docs/skew-protection
- Effect on speed: none directly; it avoids broken navigations after a deploy, and the Next docs note `use cache: remote` entries are keyed to a build/deployment id.

### `waitUntil` / `after` and OpenTelemetry
- Next `after()` uses Vercel `waitUntil`; runs up to the route's max duration (Next docs 2026-09-16).
- `@vercel/otel`: `registerOTel({ serviceName })` in `instrumentation.ts`; fetch spans recorded by default; Next 13.4+ propagates incoming trace context; "if your app uses manual OpenTelemetry SDK configuration without `@vercel/otel`, you will not be able to use Session Tracing or Trace Drains" (page 2026-11-03). Trace retention per pricing page (undated): 3 days Hobby, 14 days Pro/Enterprise. https://vercel.com/docs/tracing/instrumentation

---
## 4. Supabase

Date note: the Supabase guide pages carry no date in the rendered text. I dated them by the latest commit to the docs source file in `supabase/supabase` (atom feeds). Pages without a feed lookup stay "undated".

### Compute sizes and connection limits
Compute page (latest source commit 2026-11-27). https://supabase.com/docs/guides/platform/compute-and-disk

| Size | $/mo | CPU | RAM | Direct conns | Pooler max clients |
|---|---|---|---|---|---|
| Nano | 0 | shared | 0.5 GB | 60 | 200 |
| Micro | ~10 | shared | 1 GB | 60 | 200 |
| Small | ~15 | shared | 2 GB | 90 | 400 |
| Medium | ~60 | shared | 4 GB | 120 | 600 |
| Large | ~110 | 2 dedicated vCPU | 8 GB | 160 | 800 |
| XL | ~210 | 4 dedicated | 16 GB | 240 | 1,000 |
| 2XL | ~410 | 8 dedicated | 32 GB | 380 | 1,500 |
| 4XL | ~960 | 16 dedicated | 64 GB | 480 | 3,000 |
Larger: 8XL ~$1,870, 12XL ~$2,800, 16XL ~$3,730. Disk IOPS/throughput are "provisioned separately from compute" per the 2026-11-27 commit. Small and Medium compute is shared CPU; dedicated vCPUs start at Large.

### Supavisor vs dedicated pooler (page latest commit 2026-11-20)
https://supabase.com/docs/guides/database/connecting-to-postgres
- Shared pooler (Supavisor): transaction mode on port 6543 for serverless; session mode on 5432. IPv4 on all plans. No prepared statements in transaction mode: `prepare: false` for postgres.js and Drizzle (Frrata already uses this stack).
- Dedicated pooler (PgBouncer): `db.[ref].supabase.co:6543`, Pro and above, transaction mode only, "runs on the same machine as the database, so it has lower latency than the shared pooler"; supports prepared statements on PgBouncer 1.21+; IPv6, or IPv4 with the add-on. The page gives no millisecond figure; the size of the latency difference is **UNVERIFIED**.
- Transaction mode loses session state (`set`, advisory locks, `listen/notify`, temp tables). This matters for RLS tenant setup that uses `set_config`; it must be `set_config(..., true)` inside a transaction (my inference from the page; confirm in `withTenant()`).

### Read replicas (page undated)
https://supabase.com/docs/guides/platform/read-replicas
- Async replication with lag. The API load balancer routes `GET` to the nearest database and all other requests, and all Auth requests, to the primary. Each replica has its own endpoint and its own shared pooler connection string. Requests via a custom domain bypass the load balancer.
- Frrata accesses Postgres directly (Supavisor), not through the Data API, so the load balancer is irrelevant: it would need a second connection string and explicit read/write routing in code. The page recommends replicas for read-heavy workloads at about 80% reads and at 16XL scale, or for workload isolation. Regions available (ap-south-1?), plan requirement and price: not on this page (**UNVERIFIED**).
- Read replicas must be deleted before a major Postgres upgrade (upgrading page).

### Asymmetric JWT signing keys and `getClaims()`
- `getClaims()` reference (undated): verifies against the project's JWKS (`/auth/v1/.well-known/jwks.json`, "often cached"). "If the project does not use an asymmetric signing key (ECC or RSA), `getClaims` always sends a request to the Auth server … much like `getUser`." https://supabase.com/docs/reference/javascript/auth-getclaims
- Next.js SSR guide (undated): `getClaims()` is the method for identity checks; "The returned claims always come from decoding the JWT, not from a user lookup"; it refreshes the session when the token is near expiry; "Never trust `getSession()` inside server code"; `getUser()` "provides the most up-to-date information about the user at the cost of a network call"; on asymmetric keys (default for new projects) `getClaims()` verifies locally against cached public keys. https://supabase.com/docs/guides/auth/server-side/nextjs
- Signing keys guide (source updated 2026-11-20): migrate from the legacy secret by clicking **Migrate JWT secret** (creates a standby asymmetric key, no downtime), then **Rotate keys**, update code to use `getClaims()`, turn off "Verify JWT" on Edge Functions that used the legacy secret, disable the `anon`/`service_role` legacy keys, and wait at least 1 hour 15 minutes (with a 1-hour token expiry) before revoking the legacy secret. ES256 recommended; RS256 supported; EdDSA "coming soon". Non-expired tokens signed with the old key stay valid, so users are not signed out. JWKS cached at the Supabase edge for 10 minutes; wait at least 20 minutes after creating a standby or revoking a key. Key-state changes throttled ~5 minutes. The guide also now documents loading public keys into the app at startup for backends that cannot reach the JWKS endpoint (commit 2026-11-20). https://supabase.com/docs/guides/auth/signing-keys , https://supabase.com/docs/guides/auth/jwts
- Can `getUser()` then be skipped? Supabase's own guidance says to protect pages with `getClaims()`. The remaining trade-off (my inference, no page states it): a locally verified JWT is valid until it expires, so a user whose session was revoked or who was deleted/banned is accepted until the access token expires (default 1 hour). If the console needs immediate revocation (staff removing a member, support sessions), keep a `getUser()` or a membership lookup on the sensitive actions only. Frrata already loads membership from its own tables, so the bigger risk is stale JWT claims, not the identity.
- Auth latency numbers: **no current source found**.

### RLS performance (page undated)
https://supabase.com/docs/guides/database/postgres/row-level-security
- Wrap `auth.uid()` and helper calls in `(select ...)` so Postgres evaluates them once per statement; index every column a policy filters on (it must lead a btree index); use `security definer` helper functions with `search_path = ''` for cross-table checks; name roles with `to`. The page defers more tuning to a separate "Row Level Security performance" guide that I did not open.
- Frrata's policies use its own tenant setting rather than `auth.uid()`; the same `(select current_setting(...))` caching idea would apply (my inference, check the policy SQL).

### Query tooling
- `index_advisor` extension (undated): `create extension index_advisor;` `select * from index_advisor('<query>')`; recommends single-column btree indexes only; also in Studio's Query Performance Report. https://supabase.com/docs/guides/database/extensions/index_advisor
- `pg_stat_statements` / the Query Performance report: the optimisation page I opened did not mention them (**UNVERIFIED** from my reading). Mean/p95 per statement would have to come from `pg_stat_statements` directly (columns `mean_exec_time`, `stddev_exec_time`, `calls`; not read on a page today).
- The Supabase MCP (`get_advisors`, `query_logs`) is available in this environment for security and performance advisors.

### Postgres 17 (upgrading page, undated)
https://supabase.com/docs/guides/platform/upgrading
- Upgrade runs `pg_upgrade` on a new instance; the project goes offline for the upgrade (no fixed duration; scales with data size; higher disk IOPS shortens it). Before: delete read replicas, drop logical-replication slots, remove `reg*` types, drop deprecated extensions (on 17: `plcoffee, plls, plv8, timescaledb, pgjwt`). After: custom md5 roles need password resets; `pg_graphql >= 1.6.0` turns introspection off. Patch notes mention 15.19 and 17.11 (ltree/btree_gist reindex; pgcrypto). The page states no performance gain from 17; I found no current source for a Postgres 17 speed claim. Check whether the project is already on 17 with `select version()` (the Supabase MCP `execute_sql`).

### Network latency Vercel bom1 <-> Supabase ap-south-1
- Both are AWS ap-south-1 (Vercel regions page 2026-08-11). No published millisecond figure from a current source (**UNVERIFIED**). Measure: a `select 1` through the pooler from a bom1 function, and log it as a server timing (section 5).

---
## 5. Monitoring module: best practice

### Core Web Vitals thresholds
- From the `web-vitals` README (GoogleChrome/web-vitals; repo latest commit 2026-11-09 "Only count INP style and layout time up to the next paint"): LCP good <= 2500 ms, poor > 4000 ms; **INP good <= 200 ms, poor > 500 ms**; CLS good <= 0.1, poor > 0.25. The README page itself shows no date. https://raw.githubusercontent.com/GoogleChrome/web-vitals/main/README.md
- FCP and TTFB thresholds were not on that README. The two web.dev pages I opened are older than 12 months (web.dev vitals 2024-10-31; INP page 2025-09-02): "no current source found" for FCP/TTFB thresholds. Note p75 is the pass percentile (web.dev, dated above; the Vercel Speed Insights page 2026-09-01 also uses P75 as default).
- Soft navigations: `reportSoftNavs: true` needs Chromium 151 or later; TTFB is reported as 0; FCP/LCP cover content painted after the navigation; INP and CLS reset; read `navigationURL` (README).

### Collecting real-user metrics in Next.js
- `useReportWebVitals` (docs 2026-11-18): reports TTFB, FCP, LCP, CLS, INP with `id`, `name`, `value`, `rating`, `delta`, `navigationType` (includes `"soft-navigation"`), `navigationURL`, `navigationInteractionId`. Use a stable callback reference. Send with `navigator.sendBeacon` falling back to `fetch(..., { keepalive: true })`. https://nextjs.org/docs/app/api-reference/functions/use-report-web-vitals
- `web-vitals` library: `onINP`, `onLCP`, `onCLS`; `web-vitals/attribution` build adds ~1.5K brotli and an `attribution` object for debugging (README).
- Vercel path: `@vercel/speed-insights` + Speed Insights Plus + a drain to your own endpoint (fields in section 3). This avoids building the client collector but costs $10/project/month + $0.65 per 10,000 events on Pro.

### Server-side metrics
- `Server-Timing` (MDN, last modified 2026-07-28): `Server-Timing: db;dur=53, app;dur=47.2`; fields `dur` and `desc`; "Baseline: Widely available" since March 2023; may expose infrastructure details, so send it only to authenticated staff; JS access same-origin only, other origins need `Timing-Allow-Origin`; trailers visible only in DevTools. https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Server-Timing
- Per-route p50/p95/p99 and TTFB on the server: Observability Plus gives p75 per route (2026-07-06). p95/p99 server-side is not stated, so log request durations yourself (e.g. `after()` writing a sample row) or use OTel traces + a trace drain.
- OpenTelemetry on Vercel: `@vercel/otel` (page 2026-11-03), traces drained as OTLP/HTTP (Protobuf or JSON). A manual SDK without `@vercel/otel` loses Session Tracing and Trace Drains.
- Sampling (OTel docs, no date: **UNVERIFIED** as to date): head sampling is simple and cheap but cannot guarantee keeping error traces; tail sampling can keep errors and slow traces but needs stateful infrastructure. Vercel's drain sampling rules (by environment and path prefix) are the practical head-sampling option (2026-09-17).

### SLOs, error budget, Apdex (older sources; treat as reference only)
- Error-budget burn-rate alerting: the Google SRE Workbook gives, for a 99.9% SLO: page at 14.4x burn over 1 h (short window 5 min), 6x over 6 h (30 min), ticket at 1x over 3 days (6 h). The page is dated 2018: **no current source found**, so UNVERIFIED as current. https://sre.google/workbook/alerting-on-slos/
- Apdex = (Satisfied + Tolerating / 2) / Total; satisfied <= T, tolerating <= 4T, frustrated > 4T or a server error; New Relic default T = 0.5 s for app servers. The page has no date (copyright 2026): treat as vendor-specific definition. https://docs.newrelic.com/docs/apm/new-relic-apm/apdex/apdex-measure-user-satisfaction/

### What status dashboards show
- Shopify status (read 2026-11-29): nine components (Admin, Checkout, Storefront, POS, ...), status labels only (Operational, Degraded Performance, Partial Outage, Major Outage, Maintenance), and a daily past-incidents list (Nov 15 to Nov 29, 2026 shown). No uptime percentages or latency numbers on the page. https://www.shopifystatus.com/
- Stripe status page (https://status.stripe.com/) rendered only "Loading..." for the fetch, so its content is **UNVERIFIED**.
- Take: a component status board + incident history is what these show; latency charts are not part of Shopify's.

### Storing metrics cheaply (my recommendations, not from a source)
- Sample RUM at the client (`sampleRate`, or 10-25% of sessions), always keep poor-rated samples.
- Rollups: write raw samples to a short-retention table (7 days), then roll up hourly into (route, metric, deviceType, hour, count, p50, p75, p95, p99, good/ni/poor counts) with a cron; keep rollups 13 months. Compute percentiles from histogram buckets or `percentile_cont` at rollup time.
- Keep the monitoring writes off the hot path: `after()` (stable since 15.1.0) or `sendBeacon` to a route handler, never on the request's critical path.
- Admin module reads only across tenants through `frata_admin` (project rule ADR-0007).

---
## Recommendations for Frrata (inference; not sources)
1. **Measure before changing.** Add `useReportWebVitals` -> beacon -> a rollup table, and `Server-Timing` (db, auth, render) on console responses, then rank routes by p95. Without this the work below is guesswork.
2. **Console clicks (nonce, all-dynamic):** the facts above imply Cache Components/PPR cannot give a prerendered shell on nonce pages (CSP guide 2026-03-20). What does work on any Next 15/16 dynamic route: `loading.tsx` / Suspense boundaries at layout level so a click shows a fallback at once; `staleTimes.dynamic` of 30 s (experimental; back/forward and sibling navigation reuse); client cache (SWR/React Query as Dub and cal.com do) for list data; `useOptimistic` for mutations; and removing awaits from the layout critical path.
3. **Auth cost:** `middleware` calls `getClaims` and server components call `getUser`. If the project is on an asymmetric key, `getClaims` is a local verify; the extra `getUser` in each server component is a network call to Supabase Auth on every render. Check the key type in the Supabase dashboard (JWT signing keys); migrate if still on the legacy secret, then use `getClaims` in layouts/pages and keep `getUser` for sensitive actions. Dedupe with `React.cache` within a request.
4. **Storefront:** already ISR. Next 16 + `cacheComponents` would add a PPR shell and incremental prefetch for the storefront only (no nonce there, as `vercel/shop` shows). That is a separate migration with the breaking changes above (async APIs, `proxy.ts`, Turbopack vs the current webpack build).
5. **Cheapest first Vercel/Supabase wins:** same-region already (bom1 + ap-south-1); check Supabase compute is not shared-CPU Small/Medium under load (dedicated vCPUs start at Large); consider the dedicated pooler (Pro+, lower latency, prepared statements allowed); wrap policy function calls in `(select ...)`; index policy columns; run `get_advisors`.
6. **Vercel spend for a monitoring module:** Observability Plus is $1.20 per 1M events; Speed Insights Plus $10/project/mo + $0.65 per 10K events; drains $0.50/GB. A self-collected RUM beacon avoids the Speed Insights per-event fee, and costs only function invocations.

---
## Unverified / gaps (no current source found)
- bom1 <-> Supabase ap-south-1 round-trip latency.
- Supabase Auth latency, pooler-vs-dedicated millisecond difference, read-replica region/pricing, `pg_stat_statements` guidance page.
- Speed Insights read API; p95/p99 per route in Observability Plus.
- Whether `experimental.sri` works with `cacheComponents`.
- Stripe status dashboard content.
- Google SRE workbook (2018), Apdex (undated), OTel sampling doc (undated), React `useOptimistic` page (undated), and web.dev Core Web Vitals pages (2024-10-31 and 2025-09-02, older than 12 months).
- Whether next-forge's shared config enables cache components; cal.com's layout/auth code; Medusa's deprecation note text.
