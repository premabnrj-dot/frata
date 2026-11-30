import 'server-only'
import { revalidateTag } from 'next/cache'

// =============================================================================
// FILE: src/lib/rerender.ts — AFTER A SIGNED-IN WRITE: THE PAGE AGAIN, IN THE ACTION'S OWN REPLY (speed plan 1·5, F9)
//
// In Next 15.5 a server action that revalidates anything answers with the current page rendered again from the ROOT
// layout down (the action's request carries no RSC header, so no segment is skipped), and the browser then drops every
// page it kept. So the nav's counts (the To confirm pill, unread notices: their own Suspense in the console layout) and
// the page itself come back fresh in that one reply, and Home's Today counts are read fresh on the next visit.
//
// What it is NOT is a data purge. `revalidatePath('/console', 'layout')` (36 calls until 2026-11-30) expired the tag
// `_N_T_/console/layout`, which no cached read ever carries (a page's implicit tags name its route groups:
// `_N_T_/(console)/console/layout`), so it only ever bought this re-render; a plain path (`revalidatePath('/console/
// orders')`) would be worse: it expires every cached read on that page (the risk median among them) on every write. This
// tag names no cached entry, so nothing cached is thrown away; a write that changes a cached read purges that read's own
// tag as well (refreshShop, src/lib/storefront/refresh.ts). Proof: src/lib/__tests__/rerender.test.ts.
//
// Next 16: `refresh()` from next/cache says this directly (SP·4).
// =============================================================================

/** The tag no cached read carries: revalidating it only redraws. */
export const RERENDER_TAG = 'console:redraw'

/** The page this action was called from, drawn again in the action's reply (nav counts included); nothing cached purged. */
export function rerender() {
  revalidateTag(RERENDER_TAG)
}
