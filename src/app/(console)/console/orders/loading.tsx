import { ListSkeleton, PageSkeleton } from '@/components/ui/skeleton-page'

/** Orders: the title, the queue's tabs, the search line and the rows (as drawn, Neel N1c). */
export default function Loading() {
  return <PageSkeleton title="Orders"><ListSkeleton tabs={6} rows={9} /></PageSkeleton>
}
