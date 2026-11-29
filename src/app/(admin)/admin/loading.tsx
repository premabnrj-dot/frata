import { CardsSkeleton, PageSkeleton } from '@/components/ui/skeleton-page'

/** Any Admin page that has no skeleton of its own (Today among them): its frame as still grey lines (speed plan 1·2). */
export default function Loading() {
  return <PageSkeleton actions><CardsSkeleton figures={4} cards={2} /></PageSkeleton>
}
