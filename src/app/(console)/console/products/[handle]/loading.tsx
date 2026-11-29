import { PageSkeleton, TwoColumnSkeleton } from '@/components/ui/skeleton-page'

/** One product: photos, name and price, sizes on the left; status and organise on the right. */
export default function Loading() {
  return <PageSkeleton actions><TwoColumnSkeleton main={4} side={3} /></PageSkeleton>
}
