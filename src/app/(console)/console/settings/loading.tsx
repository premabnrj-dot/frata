import { PageSkeleton, StackSkeleton } from '@/components/ui/skeleton-page'

/** Settings and the pages under it: a list of cards (the pages in the segment have their own titles, so a grey bar). */
export default function Loading() {
  return <PageSkeleton><StackSkeleton cards={5} /></PageSkeleton>
}
