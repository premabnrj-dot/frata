'use client'

import { useEffect, useState, type ComponentType } from 'react'
import { usePathname } from 'next/navigation'
import type { NeedsYouPopupProps } from '@/app/(console)/console/needs-you-popup'

/** Loads the popup's own chunk only when there is something to show (D·1, speed review P2): every page that has
 *  nothing waiting pays only this loader's few bytes. A plain dynamic `import()` rather than `next/dynamic` —
 *  measured lighter on the shared layout bundle (next/dynamic's loadable manifest has its own fixed cost, which
 *  Orders' console page's JS budget has no room for). Never on Brand, Brand › Checkout or Notices: each already
 *  surfaces this exact decision inline (caught live — on Brand the popup sat over the review card's own
 *  Approve/Decline and blocked the click; on Notices, two live copies of the same Approve/Decline raced each
 *  other for the same click, both calling the same server action). A second, blocking copy of a choice the page
 *  already shows is pure redundancy, not an interruption. */
export function NeedsYouMount(props: NeedsYouPopupProps) {
  const pathname = usePathname()
  const [Popup, setPopup] = useState<ComponentType<NeedsYouPopupProps> | null>(null)
  useEffect(() => { let on = true; void import('./needs-you-popup').then((m) => { if (on) setPopup(() => m.NeedsYouPopup) }); return () => { on = false } }, [])
  if (pathname.startsWith('/console/brand') || pathname.startsWith('/console/notices')) return null
  return Popup ? <Popup {...props} /> : null
}
