import { PageHeader } from '@/components/layout/page-header'
import { Skeleton } from '@/components/ui/empty'
import { cn } from '@/lib/utils'

// =============================================================================
// FILE: src/components/ui/skeleton-page.tsx — WHAT A loading.tsx DRAWS (speed plan 1·2, owner call 1, 2026-11-29).
// Only for a page whose server answer takes ~300 ms or more (React holds a fallback's content back 300 ms).
//
// The page's own frame as still grey lines (§ Motion: no shimmer): the title when the segment has one page, the same
// header height as a grey bar when its children have other titles; then the cards, the table or the two columns the
// page draws. No words beyond the title (Rule 0). The root carries `data-loading` and `aria-busy`; the real page's
// header carries `data-page-ready` (PageHeader), so "the page has arrived" is never the skeleton.
// =============================================================================

const bar = 'block rounded-sm bg-line-soft'

/** The frame every skeleton shares: the main column's own rhythm (space-y-6), busy for a screen reader. */
export function PageSkeleton({ title, back, label = 'Loading', actions = false, children }: {
  /** The page's title; omit where the segment's other pages have other titles (a grey bar stands in). */
  title?: string
  back?: { href: string; label: string }
  label?: string
  actions?: boolean
  children: React.ReactNode
}) {
  return (
    <div data-loading="" aria-busy="true" aria-label={label} className="space-y-6">
      {title
        ? <PageHeader loading title={title} back={back} />
        : <div aria-hidden="true" className="flex min-h-9 items-center justify-between gap-4"><i className={cn(bar, 'h-6 w-40')} />{actions ? <i className={cn(bar, 'h-9 w-28')} /> : null}</div>}
      {children}
    </div>
  )
}

/** Tabs, a search line and a table of rows: Orders, Products, Customers, Merchants, Clients. */
export function ListSkeleton({ tabs = 4, rows = 8, search = true }: { tabs?: number; rows?: number; search?: boolean }) {
  return (
    <div className="space-y-4">
      <div aria-hidden="true" className="flex gap-5 border-b border-border pb-3">{Array.from({ length: tabs }, (_, i) => <i key={i} className={cn(bar, 'h-3 w-20')} />)}</div>
      {search ? <div aria-hidden="true" className="h-9 max-w-md rounded-md border border-line-soft" /> : null}
      <div aria-hidden="true" className="divide-y divide-line-soft rounded-lg border border-line-soft">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="flex items-center gap-4 px-4 py-3.5"><i className={cn(bar, 'h-3 w-16')} /><i className={cn(bar, 'h-3 flex-1 max-w-64')} /><i className={cn(bar, 'ml-auto hidden h-3 w-24 md:block')} /></div>
        ))}
      </div>
    </div>
  )
}

/** A row of figure cards, then wider cards: Home, Admin Today. */
export function CardsSkeleton({ figures = 4, cards = 2 }: { figures?: number; cards?: number }) {
  return (
    <>
      <div className="grid grid-cols-2 gap-2 md:gap-3 lg:grid-cols-4">{Array.from({ length: figures }, (_, i) => <Skeleton key={i} lines={[40, 70]} />)}</div>
      <div className="grid gap-4 md:grid-cols-2">{Array.from({ length: cards }, (_, i) => <Skeleton key={i} lines={[30, 100, 100, 70]} />)}</div>
    </>
  )
}

/** The main column and a side column of cards: an order, a product. */
export function TwoColumnSkeleton({ main = 3, side = 2 }: { main?: number; side?: number }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0 space-y-4">{Array.from({ length: main }, (_, i) => <Skeleton key={i} lines={[30, 100, 100, 60]} />)}</div>
      <div className="space-y-3">{Array.from({ length: side }, (_, i) => <Skeleton key={i} lines={[40, 80, 60]} />)}</div>
    </div>
  )
}

/** A list of cards, one under another: Settings and the generic page. */
export function StackSkeleton({ cards = 4 }: { cards?: number }) {
  return <div className="flex max-w-5xl flex-col gap-4">{Array.from({ length: cards }, (_, i) => <Skeleton key={i} lines={[30, 100, 70]} />)}</div>
}
