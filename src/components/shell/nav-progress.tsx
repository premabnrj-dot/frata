'use client'

import { usePathname, useSearchParams } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'

// =============================================================================
// FILE: src/components/shell/nav-progress.tsx — the top progress bar.
//
// A page whose server answer takes about 300 ms or more has a loading.tsx (orders, an order, a product, analytics;
// frata-design-language § Console patterns · Loading: React holds a fallback's content back 300 ms, so a faster page
// is better off without one). This 2 px ink bar covers every other move, and a move a skeleton cannot show (a
// search-param link, a form's redirect, a hard load): it appears only
// if the move takes longer than 150 ms, so quick ones show nothing. It starts
// on a click on an internal link (the leave guard stops the click and moves
// later, through startNavigation()), and stops when
// the path or search changes, or after 10 s. Reduced motion: no animation.
// =============================================================================

const START = 'frata:navigation-start'
const END = 'frrata:navigation-end'

/** For code that moves with router.push (the leave guard): show the bar as a link click would. */
export function startNavigation() { window.dispatchEvent(new Event(START)) }
/** A form whose action settled without a new URL (a redirect to the page already showing, or an error): stop the bar. */
export function endNavigation() { window.dispatchEvent(new Event(END)) }

export function NavProgress() {
  const path = usePathname(), search = useSearchParams()
  const [state, setState] = useState<'idle' | 'run' | 'done'>('idle')
  const timers = useRef<number[]>([])
  const clear = () => { timers.current.forEach((t) => window.clearTimeout(t)); timers.current = [] }
  useEffect(() => {
    const start = () => { clear(); timers.current.push(window.setTimeout(() => setState('run'), 150), window.setTimeout(() => setState('idle'), 10_000)) }
    const onClick = (e: MouseEvent) => {
      // Not e.defaultPrevented: Next's <Link> prevents every local click itself. A click the leave guard holds back
      // never gets here (its capture listener stops it); its own move calls startNavigation() (impact review U·2a).
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      const a = (e.target as HTMLElement).closest('a')
      if (!a || a.target === '_blank' || a.hasAttribute('download')) return
      const url = new URL(a.href, location.href)
      if (url.origin !== location.origin || (url.pathname === location.pathname && url.search === location.search)) return
      start()
    }
    const end = () => { clear(); setState((s) => (s === 'run' ? 'done' : 'idle')); timers.current.push(window.setTimeout(() => setState('idle'), 400)) }
    document.addEventListener('click', onClick)
    window.addEventListener(START, start)
    window.addEventListener(END, end)
    return () => { document.removeEventListener('click', onClick); window.removeEventListener(START, start); window.removeEventListener(END, end); clear() }
  }, [])
  // While a move runs, the page it leaves is marked busy, and its lists dim (rule 4: opacity only for loading; a
  // screen reader hears the region is busy). Lists never move; they dim and the new one replaces them.
  useEffect(() => {
    const main = document.getElementById('content')
    if (state === 'run') main?.setAttribute('aria-busy', 'true')
    else main?.removeAttribute('aria-busy')
  }, [state])
  useEffect(() => {
    clear()
    setState((s) => (s === 'run' ? 'done' : 'idle'))
    timers.current.push(window.setTimeout(() => setState('idle'), 400))
  }, [path, search])
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-x-0 top-0 z-50 h-0.5 print:hidden">
      <div className={`h-full w-full origin-left bg-thread motion-reduce:transition-none ${state === 'run' ? 'scale-x-[0.8] animate-nav-run' : state === 'done' ? 'scale-x-100 opacity-0 transition-[scale,opacity] duration-base ease-standard' : 'scale-x-0 opacity-0'}`} />
    </div>
  )
}
