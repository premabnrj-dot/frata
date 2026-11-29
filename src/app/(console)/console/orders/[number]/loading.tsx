import { PageSkeleton, TwoColumnSkeleton } from '@/components/ui/skeleton-page'

/** One order: the lines and the timeline on the left, the customer and money on the right. */
export default function Loading() {
  return <PageSkeleton actions><TwoColumnSkeleton main={3} side={3} /></PageSkeleton>
}
