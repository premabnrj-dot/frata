import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
const R = '/home/user/frata/.claude/worktrees/agent-a1264c0066eda6a92/src/app/'
const w = (p, s) => { mkdirSync(dirname(R + p), { recursive: true }); writeFileSync(R + p, s) }
w('(console)/console/loading.tsx', `import { CardsSkeleton, PageSkeleton } from '@/components/ui/skeleton-page'

/** Any Console page that has no skeleton of its own (Home among them): its frame as still grey lines (speed plan 1·2). */
export default function Loading() {
  return <PageSkeleton actions><CardsSkeleton /></PageSkeleton>
}
`)
w('(console)/console/orders/loading.tsx', `import { ListSkeleton, PageSkeleton } from '@/components/ui/skeleton-page'

/** Orders: the title, the queue's tabs, the search line and the rows (as drawn, Neel N1c). */
export default function Loading() {
  return <PageSkeleton title="Orders"><ListSkeleton tabs={6} rows={9} /></PageSkeleton>
}
`)
w('(console)/console/orders/[number]/loading.tsx', `import { PageSkeleton, TwoColumnSkeleton } from '@/components/ui/skeleton-page'

/** One order: the lines and the timeline on the left, the customer and money on the right. */
export default function Loading() {
  return <PageSkeleton actions><TwoColumnSkeleton main={3} side={3} /></PageSkeleton>
}
`)
w('(console)/console/orders/print/loading.tsx', `export { default } from '../../loading'\n`)
w('(console)/console/products/loading.tsx', `import { ListSkeleton, PageSkeleton } from '@/components/ui/skeleton-page'

/** Products: the title, the status tabs, the search line and the rows. */
export default function Loading() {
  return <PageSkeleton title="Products"><ListSkeleton tabs={5} rows={9} /></PageSkeleton>
}
`)
w('(console)/console/products/[handle]/loading.tsx', `import { PageSkeleton, TwoColumnSkeleton } from '@/components/ui/skeleton-page'

/** One product: photos, name and price, sizes on the left; status and organise on the right. */
export default function Loading() {
  return <PageSkeleton actions><TwoColumnSkeleton main={4} side={3} /></PageSkeleton>
}
`)
for (const c of ['new', 'tax', 'import', 'photos']) w(`(console)/console/products/${c}/loading.tsx`, `export { default } from '../../loading'\n`)
w('(console)/console/settings/loading.tsx', `import { PageSkeleton, StackSkeleton } from '@/components/ui/skeleton-page'

/** Settings and the pages under it: a list of cards (the pages in the segment have their own titles, so a grey bar). */
export default function Loading() {
  return <PageSkeleton><StackSkeleton cards={5} /></PageSkeleton>
}
`)
w('(admin)/admin/loading.tsx', `import { CardsSkeleton, PageSkeleton } from '@/components/ui/skeleton-page'

/** Any Admin page that has no skeleton of its own (Today among them): its frame as still grey lines (speed plan 1·2). */
export default function Loading() {
  return <PageSkeleton actions><CardsSkeleton figures={4} cards={2} /></PageSkeleton>
}
`)
w('(admin)/admin/merchants/loading.tsx', `import { ListSkeleton, PageSkeleton } from '@/components/ui/skeleton-page'

/** Admin › Merchants: the title, the search line and the rows. */
export default function Loading() {
  return <PageSkeleton title="Merchants"><ListSkeleton tabs={0} rows={9} /></PageSkeleton>
}
`)
for (const c of ['new', '[id]']) w(`(admin)/admin/merchants/${c}/loading.tsx`, `export { default } from '../../loading'\n`)
w('(partner)/partner/(workspace)/loading.tsx', `import { ListSkeleton, PageSkeleton } from '@/components/ui/skeleton-page'

/** The partner workspace (Clients first): its frame as the rows of a table, still and grey (speed plan 1·2). */
export default function Loading() {
  return <PageSkeleton actions><ListSkeleton tabs={0} rows={6} search={false} /></PageSkeleton>
}
`)
w('(lookeditor)/loading.tsx', `/** The customizer while it opens: its own frame is the editor, so a still grey panel beside the canvas, no words. */
export default function Loading() {
  return (
    <div data-loading="" aria-busy="true" aria-label="Loading" className="grid min-h-dvh grid-cols-[320px_minmax(0,1fr)]">
      <div aria-hidden="true" className="space-y-3 border-r border-line-soft p-4">{[60, 100, 100, 70, 100].map((w, i) => <i key={i} className="block h-3 rounded-sm bg-line-soft" style={{ width: \`\${w}%\` }} />)}</div>
      <div aria-hidden="true" className="bg-sunk" />
    </div>
  )
}
`)
