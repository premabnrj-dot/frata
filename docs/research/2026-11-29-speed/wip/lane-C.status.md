# Lane C report (paused by coordinator)

Worktree: /home/user/frata/.claude/worktrees/agent-a1264c0066eda6a92 (branch worktree-agent-a1264c0066eda6a92, fast-forwarded to claude/youthful-cannon-llzwp3 first; it lacked the plan).
My Postgres (/var/tmp/frata-e2e-500), build, fakes: stopped.

## 1·1 DONE (committed f22629d)
e2e/flows/92-loading-boundary.mjs. With loading.tsx boundaries in the tree on Next 15.5.29: a search-param link (Orders tab, Products tab), a path change, a redirect() (old product handle) and a 404 all commit; a slow page (held 1.5 s) shows its skeleton, then the real page. GREEN. Ekatan's failure is gone, so 1·2, not 1·2b.
Caveat: A to D cannot be made red on this Next; E goes red without boundaries (not run separately).

## 1·2 DONE (committed f22629d)
- Generic loading.tsx: Console, Admin, partner workspace, customizer ((lookeditor)/loading.tsx).
- Specific: Orders, an order, Products, a product, Settings, Admin Merchants. Analytics and Billing already had one; I marked them `data-loading`. Home, Admin Today and partner Clients use their surface's generic one, because their pages sit at the surface root.
- Re-export files cover child pages with other titles: orders/print, products/{new,tax,import,photos}, merchants/{new,[id]}.
- Skeletons come from src/components/ui/skeleton-page.tsx. The root has `data-loading`; `PageHeader` has `data-page-ready`, and skeletons pass `loading` so they do not.
- next.config.ts: `experimental.staleTimes.dynamic = 30`.
- Docs: design-language SKILL.md 10.10.0 and states.md updated; NavProgress header comment updated.
- Nav links had no `prefetch={false}` to remove; row lists keep theirs.

Measured (local lab, 5,010 orders, medians of 3; scripts and raw data in scratchpad/lane-c/):

| Page | Click to skeleton (after) | Click to content before | Click to content after |
|---|---|---|---|
| Orders | 23 ms | 200 ms | 339 ms |
| Products | 23 ms | 123 ms | 328 ms |
| Settings | 22 ms | 75 ms | 342 ms |
| Analytics | 19 ms | 25 ms (was the existing skeleton) | 330 ms |
| Customers | 21 ms | 57 ms | 330 ms |

Content takes about 330 ms on every page. The server answers an RSC request in 30-60 ms; I believe React throttles revealing content after a fallback has shown (~300 ms). I did not prove this. A page that answers in under 300 ms is therefore slower to its content with a skeleton (this is a consequence of the owner-approved design). Revert for one page: delete its loading.tsx. Worth reporting to the owner and to lane M.
Auth calls per Console page load including prefetches: 24 before, 32 after. Prefetches now reach the middleware and get the loading shell back. It should drop to 0 per prefetch after 1·3 (middleware skipping updateSession on prefetch). Not re-measured; `npm run speed` did not exist.
Gates and typecheck were clean at the commit.

Note for lane W (M3): staleTimes means a cached page can be another store's; TenantCheck stays. Whole-form actions must carry the expected store. I did not touch actions.

## 1·10 PARTLY (UNCOMMITTED in the worktree)
Done in files:
- Products search through a rows GET: new `products/rows/route.ts` (member with catalogue.read via requireMember; Builder gets 403 and the island falls back to router.replace). New `products-live.tsx` island (150 ms debounce, abort, replaceState; clones the server's `table` element with the live rows). New `list-words.ts`. `products-list-view.tsx` now uses the island. Nothing in page.tsx was changed.
- Editor: `memo` on the variant grid, options, details, size chart and colours panels, with stable `useCallback` handlers; next/dynamic for the Details, SizeChart, Seo, Tax, Label, Colours, Stories, Pairs, Status, WhatsApp and Organise panels, plus VariantGrid, Photos, ProductMore and SaveBar. Cell, EMPTY_CELL and shopperSees moved to cells.ts (re-exported by variant-grid). video-panel.tsx and share-sheet.tsx are now thin dynamic wrappers over `*-body.tsx` files (git mv).
- Content: new `content/_components/tab-panels.tsx` (dynamic Bars, Menus, Pages, Faq, ContactLine). I swapped the five imports in content/page.tsx (lane A's file; import lines only).
- live-search-field.tsx comment updated.

Weights (npm run weight):
- Content page: 154.8 -> 128.5 kB.
- Product editor: 176.5 -> 153.5 kB with the lazy panels, VariantGrid, Photos and ProductMore. The ShareSheet and SaveBar wrappers were added after that; their build was stopped, so the weight is NOT measured.
- Still needed: at most 149.5 kB. Further idea: src/domains/tax/rates.ts (about 2 kB gz) stays in the editor because of `readiness` and the Tax summary. Moving the Tax summary and readiness' taxReady into a lazy TaxSection would drop it.

Next steps:
1. `node scratchpad/lane-c/boot.mjs new` (builds, then fails at check:pdf-trace because node_modules is a symlink; .next is still built). Then `npm run weight -- '/(console)/console/products/[handle]/page'`.
2. Lower the pins in scripts/lib/app-budget.mjs: content/page 157.6 -> measured+2, products/[handle]/page 177.7 -> measured+2, and any other page whose weight dropped (Home 144.0 since the ShareSheet is lazy).
3. `npx vitest run` on the touched areas, `npm run typecheck`, `npm run gates`.
4. e2e with `E2E_PORT_OFFSET=500 node e2e/run.mjs --only products-list,loading-boundary,products-pr0,content,builders --no-build`. Add a step to 79-products-list: type in the search box, the rows change, and the URL gets ?q= without a page render. Check Builder 86-builders sweeps /console/products/rows (expects refusal). Check the `cloneElement` of the server `table` element works in the browser (not yet exercised).
5. Commit with the trailer. Add "Docs: unaffected" for ux-foundation.md (PageHeader only gained an attribute).
6. Not done: the partner Clients specific skeleton (it uses the workspace generic), the Admin Today specific one (admin generic), and the after-1·3 Auth-per-prefetch measurement.

Commits since 7503be6: f22629d (1·1 and 1·2).
