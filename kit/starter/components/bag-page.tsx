'use client'

import { lazy, Suspense, useEffect, useState } from 'react'
import type { BagWords } from './bag-view'

const View = lazy(() => import('./bag-view'))

/** /bag: the bag lives in this browser, so the server has nothing to draw. The view's code loads right after the page does
 *  (not in its first load: the page's script budget is for what a shopper needs to read it). */
export function BagPageView({ words }: { words: BagWords }) {
  const [on, set] = useState(false)
  useEffect(() => set(true), [])
  return <Suspense fallback={<p className="mut">Loading your bag…</p>}>{on ? <View words={words} /> : <p className="mut">Loading your bag…</p>}</Suspense>
}
