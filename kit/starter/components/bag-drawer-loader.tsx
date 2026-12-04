'use client'

import { lazy, Suspense, useRef } from 'react'
import { useDrawer } from '@/lib/bag'
import type { BagWords } from './bag-view'

const Drawer = lazy(() => import('./bag-drawer'))

/** In the layout: costs nothing until the bag is first opened (nothing renders, so the server sends nothing), then the
 *  drawer's code loads once. React.lazy rather than next/dynamic: it adds no runtime to every page. */
export function BagDrawerLoader({ words }: { words: BagWords }) {
  const seen = useRef(false)
  if (useDrawer().open) seen.current = true
  return seen.current ? <Suspense fallback={null}><Drawer words={words} /></Suspense> : null
}
