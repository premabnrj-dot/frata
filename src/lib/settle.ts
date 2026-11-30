// =============================================================================
// FILE: src/lib/settle.ts — AFTER A WRITE: ONE RENDER, AND A REFRESH ONLY WHEN THAT RENDER NEVER LANDED (speed plan 1·5)
//
// An action that redraws (src/lib/rerender.ts, or any revalidate) already answers with the whole page drawn again; a
// router.refresh() after it was a second full render that raced the first (frata-gotchas row 73), and the old settle()
// was two more. But Next 15.5 now and then never commits an action's own update (frata-gotchas row 70, an open
// problem). So: <Drawn> (in AppShell, src/components/shell/drawn.tsx) counts every server draw this tab commits; a write
// remembers the count when the person last pressed something (or the caller passes `drawnNow()` from before its call),
// and settle() refreshes ONCE, after WAIT_MS, only if no draw came since: one render per write, which e2e 40-queue
// counts (one action request, no refresh).
// A surface without <Drawn> (the look customizer) never counts, and gets its one refresh, as before minus one.
// =============================================================================

/** How long a write waits for its own reply's draw before refreshing (the reply streams the whole page). */
export const WAIT_MS = 1500

let drawn = 0
let atInput = 0
if (typeof window !== 'undefined') {
  // The press that starts a write: the draws after it are that write's (or newer: either is the fresh page).
  for (const kind of ['pointerdown', 'keydown'] as const) window.addEventListener(kind, () => { atInput = drawn }, true)
}

/** One server draw committed in this tab (called by <Drawn> when its render id changes). */
export function noteDrawn() { drawn++ }
/** The draws committed so far: read before an action, pass to settle(). */
export const drawnNow = () => drawn

/** After an action resolved ok: nothing, if its reply's draw has landed (or lands within WAIT_MS); else one refresh. */
export function settle(router: { refresh: () => void }, since: number = atInput) {
  if (drawn > since) return
  setTimeout(() => { if (drawn <= since) router.refresh() }, WAIT_MS) // clock-ok: in a handler or timer, never at render
}

/** A refresh no action asked for (a support visit ran out, the store changed in another tab): refresh now, and once
 *  more 700 ms later only if that refresh's draw was dropped (a refresh that lands while a response still streams can
 *  be, frata-gotchas row 70). */
export function refreshSettled(router: { refresh: () => void }) {
  const since = drawn
  router.refresh()
  setTimeout(() => { if (drawn <= since) router.refresh() }, 700) // clock-ok: in a handler or timer, never at render
}
