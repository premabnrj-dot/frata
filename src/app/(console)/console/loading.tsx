import { CardsSkeleton, PageSkeleton } from '@/components/ui/skeleton-page'

/** Any Console page that has no skeleton of its own (Home among them): its frame as still grey lines (speed plan 1·2). */
export default function Loading() {
  return <PageSkeleton actions><CardsSkeleton /></PageSkeleton>
}
