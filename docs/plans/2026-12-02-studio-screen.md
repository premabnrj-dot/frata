# Studio screen, revised: built as drawn
Status: active · Date: 2026-12-02 · Branch `claude/wizardly-tesla-3sv2gw` · For the owner, through the orchestrator
**Mockup:** https://claude.ai/artifact/JZZH59tY5n8HQSRf2rkoG4 (`docs/mockups/2026-12-02-studio-screen.html`)
**Approved:** owner, 2026-12-02 ("approved with recommendations": calls 1–8 as recommended, findings 1–11)
**Review:** design-system-reviewer after build, 2026-12-02
**Review:** words-reviewer after build, 2026-12-02
**Review:** mockup-parity-reviewer after build, 2026-12-02

Moves ranked problem 5 (a premium storefront built as code by partners or the agent): the screen a partner builds in
gives the preview the room, says what the agent is doing on one line, and points at what needs the person. The measure
is the parity review against the mockup at 1280 and 390, every state, and the flows below staying green.

## What it does NOT change
- No new data, table, column, route, action or tool. The page reads what it read (chat, brand, credits, site).
- The preview card's data from V2a·10b stays: version numbers, check rows (failures first), the stop card's words and
  Build again, Versions' rows. Only where each is drawn moves.
- Polling, `say()` and the one polite region, Send / Stop / Apply / Not this, Builder read-only, the K-lane refusals,
  the sandboxed preview frame (`allow-same-origin` only), the keys (`[`, `\`, `?`, F6; 1–4 now open the panel's tabs).
- The test-only fixture page (`/partner/fixtures/studio`, flow 96) keeps the 2026-11-22 workbench shell as drawn then.

## Owner's calls, as taken
1 panel closed at every visit, widths kept · 2 a failed build's card in the chat · 3 Code tab hidden until a code view
exists · 4 page tabs are the website's first four pages, the rest in a menu, the preview follows the tab · 5 the preview
starts at Phone · 6 working is the existing info blue · 7 "Ask the agent to fix" fills the box, never sends · 8 the
phone's foot is Chat and Website, the panel a sheet.

Page tabs, read: the website's pages are Home, then the links of the store's own header, in order, read from the
preview frame after it loads (same origin, no script runs inside it). No read is added on the server.

## Tasks
| # | Task | Verify |
|---|---|---|
| 1 | Pure rules first, with tests: progress steps from the turn and the card, the panel's notice and which tab it opens, pulse once per event, the top row's overflow by width, the version tag, the pages from the frame's links (`src/domains/studio/screen.ts`) | `npx vitest run src/domains/studio` |
| 2 | One switch: `Tabs variant="switch"` (sizes sm and lg, a tab may control a region instead of a panel), used for pages, Phone or Computer, the panel's tabs and the phone's Chat or Website | vitest, flow 99 |
| 3 | The screen (`studio/_live/screen.tsx`): the 48 px top row with ⋯ by width, the chat (no name, the person on the tint, plain replies, one line when empty), five steps and the moving line, the failed build card in the chat, the icon Send and square Stop, the closed panel with its count or dot and a pulse of three, the panel on the right (over the preview from 768 to 1023), the phone's two views and the sheet | flows 99, 106 |
| 4 | Tokens: `--on-warn-mark` (the count's digit), the motion keyframes with check:motion's named exceptions, reduced motion static | `npm test` (check:contrast, check:motion) |
| 5 | Flows: studio-agent, site-preview and studio-pentest locators moved to the new screen; shots at 1280 and 390 of every state | `npm run e2e -- --only studio,studio-agent,studio-pentest,site-preview` |
| 6 | Weight: the Studio page stays under its 133.4 kB pin | `npm run build` |

## Deviations
| Mockup element | What was built | Reason | Owner seen |
|---|---|---|---|
| The count on the panel button, white on amber | The count in ink (`--on-warn-mark`, g950) on the warn mark | A law: white on the warn mark reads 3.1:1, under WCAG 1.4.3's 4.5:1 for text (check:contrast holds the pair) | yes, accepted 2026-12-02 |
| The amber mark `#D98E1A` | The existing warn mark `#C98318` | A law: the drawn amber is 2.68:1 on white, under 3:1 for a mark (Neel N0's own deviation); no new colour enters the palette | yes, accepted 2026-12-02 |
| Text 3 for "No requests yet", the steps done, the steps not yet reached and the menu's keys | Text 2 | A law: text 3 is 3.4:1 on white, under 4.5:1 for words (text 3 is for icons only) | yes, accepted 2026-12-02 |
| Design: Colours, Headings, Body, Corners, Spacing | The same rows, and a Logo row when the store has a logo | A fact the mockup did not have: Apply changes the logo too, and the old Design showed it | yes, accepted 2026-12-02 |
| "Open preview in a new tab" always in the row | Drawn only when the shown preview has its own link | A fact: before a site's first build there is no link; opening the store preview frame in a tab would run the store's scripts on the console's origin | yes, accepted 2026-12-02 |
| Pages Home, Product, Size help | Home, then the store's own header links, read from the preview frame | The mockup's pages were samples (owner call 4: the website's first four pages); no read is added on the server | yes, accepted 2026-12-02 |
| Steps under every request | Steps only while a request runs, and after one that asked for a build | A fact: a request that changes only Brand never builds, so Building, Checking and Ready would say what did not happen | yes, accepted 2026-12-02 |
| Design's Colours: four swatches | The four main colours as drawn, then "+7 more", which opens all eleven with their names and values | A fact: the brand record has eleven colours, and Apply can change any of them | yes, accepted 2026-12-02 |
| Stop (the square) while a build runs | Send's arrow stays, off (aria-disabled, dimmed), until the build ends | A fact: a build can't be cancelled from Studio in phases 0–1, so a Stop would stop nothing | yes, accepted 2026-12-02 |
| "212 kB first load. The limit is 150 kB." | "{kb} kB first load. The limit is 120 kB." | A fact: the gate's real limit is 120 kB (gate.ts `GATE_LIMITS.firstLoadKb`) | yes, accepted 2026-12-02 |
| "v7" in the top row before any build | No version tag until the first build | A fact: before the first build there is no version to name | yes, accepted 2026-12-02 |
| Build again and Ask the agent to fix at 30 px on a phone; the switch tabs and Send and Stop under 44 px on a phone | 44 px on a phone (desktop as drawn) | A law: a phone's touch targets are 44 px (§ UX foundation; WCAG 2.5.5) | yes, accepted 2026-12-02 |
| The chosen switch tab and the preview frame with e1 (a soft shadow) | A hairline edge, no shadow | Design review: a shadow is for what floats (§ Depth); a tab and a frame rest | yes, accepted 2026-12-02 |

## As built
- The live screen is `studio/_live/screen.tsx` (layout, keys, widths, the pulse), `top-parts.tsx` (the top row, loaded
  after the first paint), `stage.tsx` (the preview), `panel.tsx` (loaded when first opened), `components/studio/steps.tsx`
  (loaded with the chat's step row). Rules: `src/domains/studio/screen.ts`, `steps.ts`, `screen-keys.ts` (tested).
- Stop exists today (`stopAction`), so Send becomes the square Stop while the agent works, as drawn.
- Each lazy part sits in its own Suspense boundary: next/dynamic adds none for a part drawn on the server, and one
  suspending part held the whole page's hydration (the chat's box answered late; flow studio-pentest found it).
- Versions' rows: an earlier ready build reads Earlier; one running reads Building in the working blue (`rowChip`).
- Weight: the Studio page 131.5 kB first load after the review fixes (131.4 before them, 132.8 before the screen; pin 133.4).
- Debt: the fixture page `/partner/fixtures/studio` (flow 96) keeps the 2026-11-22 shell (`components/studio/shell.tsx`)
  as approved then. Retire both when the fixture is no longer the workbench's reference.

## Practices recorded in skills
`frata-design-language` § Neel primitives: `Tabs variant="switch"`, the one switch on a screen.
