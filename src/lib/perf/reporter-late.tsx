'use client'

import { lazy, Suspense } from 'react'

// The signed-in speed reporter (reporter.tsx) loads after the page has hydrated, as its own chunk: it measures, it never
// draws, and its observers read the landing page's entries from the browser's buffer (`buffered: true`), so a late start
// loses nothing. Keeping it out of the shell's first load takes ~0.9 kB gzipped off every Console, Admin and partner page
// (speed plan 1·10: settings/[section] was over its limit, six pages inside the margin). React.lazy, not next/dynamic:
// next/dynamic's loader put 1.0 kB in the layout's chunk, more than it saved.
const Reporter = lazy(() => import('./reporter').then((m) => ({ default: m.PerfReporter })))

export function PerfReporter() {
  return <Suspense fallback={null}><Reporter /></Suspense>
}
