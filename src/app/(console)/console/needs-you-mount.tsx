'use client'

import { useEffect, useState, type ComponentType } from 'react'
import type { NeedsYouPopupProps } from '@/app/(console)/console/needs-you-popup'

/** Loads the popup's own chunk only when there is something to show (D·1, speed review P2): every page that has
 *  nothing waiting pays only this loader's few bytes. A plain dynamic `import()` rather than `next/dynamic` —
 *  measured lighter on the shared layout bundle (next/dynamic's loadable manifest has its own fixed cost, which
 *  Orders' console page's JS budget has no room for). */
export function NeedsYouMount(props: NeedsYouPopupProps) {
  const [Popup, setPopup] = useState<ComponentType<NeedsYouPopupProps> | null>(null)
  useEffect(() => { let on = true; void import('./needs-you-popup').then((m) => { if (on) setPopup(() => m.NeedsYouPopup) }); return () => { on = false } }, [])
  return Popup ? <Popup {...props} /> : null
}
