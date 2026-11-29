import { ListSkeleton, PageSkeleton } from '@/components/ui/skeleton-page'

/** Admin › Merchants: the title, the search line and the rows. */
export default function Loading() {
  return <PageSkeleton title="Merchants"><ListSkeleton tabs={0} rows={9} /></PageSkeleton>
}
