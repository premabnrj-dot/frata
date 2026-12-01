import { Skeleton } from '@/components/ui/empty'
import { PageSkeleton } from '@/components/ui/skeleton-page'
import { cn } from '@/lib/utils'

// Admin › Speed while its sources answer (mockup § States, loading): the header, the four tabs, two cards and a table, as grey lines.
export default function Loading() {
  return (
    <PageSkeleton title="Speed" label="Loading Speed">
      <div aria-hidden="true" className="flex gap-5 border-b border-border pb-3">{['w-16', 'w-12', 'w-16', 'w-20'].map((w, i) => <i key={i} className={cn('block h-3 rounded-sm bg-line-soft', w)} />)}</div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><Skeleton lines={[60, 40, 100]} /><Skeleton lines={[60, 40, 100]} /></div>
      <Skeleton lines={[70, 55]} />
    </PageSkeleton>
  )
}
