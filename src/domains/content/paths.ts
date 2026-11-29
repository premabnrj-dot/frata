// =============================================================================
// FILE: src/domains/content/paths.ts — SHOP_PATH, the one rule for a link inside a shop (S7a·2, orchestrator's ruling 1).
// Content's menus and bars, the page designs, the Storefront API's content mapper and S5a's policy view all read it
// here: never a copy, never a looser string. No zod: a browser half (themes/sections-facts.ts) imports it. Its one zod
// wrapper, shopPath, is path-schema.ts beside it.
// =============================================================================

/** A link inside the shop only: never an outside URL (spec § Sections rules). */
export const SHOP_PATH = /^\/(?:|products|products\/[a-z0-9-]{1,80}|collections\/[a-z0-9-]{1,80}|policies\/(?:shipping|returns|privacy|terms|contact)|pages\/[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?)$/
