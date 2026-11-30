'use client'

import { useRouter } from 'next/navigation'
import { useOptimistic, useTransition } from 'react'

// TEST-ONLY (see page.tsx). Each button runs the redraw action inside a transition, as useOptimistic needs; the page
// shows the server's draw id (`drawn`, new on every server render) through useOptimistic, and whether the transition is
// still pending. A settled run: pending false and a new id (the reply committed). A refused run: the optimistic mark
// gone again, the old id back.
export function Probe({ drawn, redraw }: { drawn: string; redraw: (fail?: boolean) => Promise<{ ok: boolean }> }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [shown, mark] = useOptimistic(drawn, (_now: string, next: string) => next)
  const go = (how: 'plain' | 'refresh' | 'refused') => start(async () => {
    mark('marked')
    await redraw(how === 'refused')
    if (how === 'refresh') router.refresh()
  })
  return (
    <section aria-label="Transition probe" data-probe="" data-pending={pending ? 'true' : 'false'} data-shown={shown} className="space-y-2">
      <p>{shown}</p>
      <button type="button" onClick={() => go('plain')}>Run</button>
      <button type="button" onClick={() => go('refresh')}>Run and refresh</button>
      <button type="button" onClick={() => go('refused')}>Run refused</button>
    </section>
  )
}
