'use client'

import dynamic from 'next/dynamic'

// =============================================================================
// FILE: src/app/(console)/console/content/_components/tab-panels.tsx — THE CONTENT TABS' EDITORS, LOADED WHEN SHOWN
// (speed plan 1·10). The page draws one tab at a time, but a static import put all five editors in its first load
// (154.8 kB gzipped against 150). Each loads on its own when its tab renders; the types stay where they were made.
// =============================================================================
export type { BarRow } from './bars'
export type { PageRowView, PreviewSetup } from './pages'

export const Bars = dynamic(() => import('./bars').then((m) => m.Bars))
export const Menus = dynamic(() => import('./menus').then((m) => m.Menus))
export const Pages = dynamic(() => import('./pages').then((m) => m.Pages))
export const Faq = dynamic(() => import('./faq').then((m) => m.Faq))
export const ContactLine = dynamic(() => import('./contact').then((m) => m.ContactLine))
