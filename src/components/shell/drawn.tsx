'use client'

import { useEffect } from 'react'

// The tab's draw count for settle() (src/lib/settle.ts): every server draw of the shell this tab commits, and the count
// when the person last pressed something (the draws after a press are that write's, or newer: either is the fresh page).
type Count = { n: number; atPress: number }
const g = globalThis as { __drawn?: Count }
if (typeof window !== 'undefined' && !g.__drawn) {
  const c: Count = (g.__drawn = { n: 0, atPress: 0 })
  for (const kind of ['pointerdown', 'keydown']) window.addEventListener(kind, () => { c.atPress = c.n }, true)
}

/** `id` is new on every server render (an action's reply that redrew, a refresh): each one committed counts. */
export function Drawn({ id }: { id: string }) {
  useEffect(() => { if (g.__drawn) g.__drawn.n++ }, [id])
  return null
}

/** A refresh no action asked for (a support visit ran out, the store changed in another tab): now, and again 700 ms
 *  later, since a refresh that lands while a response still streams can be dropped (frata-gotchas row 70). The shell's
 *  own (TenantCheck, ExpiryRefresh): it lives here, out of the pages' chunks. */
export function refreshSettled(router: { refresh: () => void }) {
  router.refresh()
  setTimeout(() => router.refresh(), 700) // clock-ok: in a handler or timer, never at render
}
