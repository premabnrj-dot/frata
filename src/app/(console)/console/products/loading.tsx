import { ListSkeleton, PageSkeleton } from '@/components/ui/skeleton-page'

/** Products: the title, the status tabs, the search line and the rows. */
export default function Loading() {
  return <PageSkeleton title="Products"><ListSkeleton tabs={5} rows={9} /></PageSkeleton>
}
