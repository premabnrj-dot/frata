// =============================================================================
// FILE: src/lib/settle.ts — AFTER A WRITE: ONE RENDER, AND A REFRESH ONLY WHEN THAT RENDER NEVER LANDED (speed plan 1·5)
//
// An action that redraws (src/lib/rerender.ts, or any revalidate) already answers with the whole page drawn again; a
// router.refresh() after it was a second full render that raced the first (frata-gotchas row 73), and the old settle()
// was two more. But Next 15.5 now and then never commits an action's own update (frata-gotchas row 70, an open
// problem). So <Drawn> (in AppShell, src/components/shell/drawn.tsx) counts every server draw this tab commits and the
// count at the person's last press; settle() refreshes ONCE, 400 ms after the action resolved, only if no draw came since that press (or
// since `drawnNow()` read by the caller before its call): one render per write, which e2e 40-queue counts.
// A page without <Drawn> (/handover, /join: no AppShell) counts nothing and gets one refresh at once, as before minus one.
// Kept this small on purpose: every page that writes carries it (the counting, and refreshSettled, live in drawn.tsx,
// which only the shell loads).
// =============================================================================

// Written for size (no optional chaining: it compiles to long ternaries). `__drawn`: { n, atPress }, or absent.
const count = (): { n: number; atPress: number } | 0 => (globalThis as { __drawn?: { n: number; atPress: number } }).__drawn || 0

/** The draws committed so far: read before an action, pass to settle(). */
export const drawnNow = () => { const c = count(); return c ? c.n : 0 }

/** After an action resolved ok: nothing, if its reply's draw has landed (or lands within 400 ms: the reply commits as the action resolves); else one refresh. */
export function settle(router: { refresh: () => void }, since?: number) {
  const c = count()
  if (!c) return router.refresh()
  const s = since === undefined ? c.atPress : since
  if (c.n <= s) setTimeout(() => { if (c.n <= s) router.refresh() }, 400) // clock-ok: in a handler or timer, never at render
}
