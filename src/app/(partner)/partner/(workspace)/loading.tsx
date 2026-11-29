import { ListSkeleton, PageSkeleton } from '@/components/ui/skeleton-page'

/** The partner workspace (Clients first): its frame as the rows of a table, still and grey (speed plan 1·2). */
export default function Loading() {
  return <PageSkeleton actions><ListSkeleton tabs={0} rows={6} search={false} /></PageSkeleton>
}
