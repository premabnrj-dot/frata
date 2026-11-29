import { PageSkeleton, StackSkeleton } from '@/components/ui/skeleton-page'

/** Print pages sit under Orders, whose list skeleton would name the wrong page: a grey title bar and cards instead. */
export default function Loading() {
  return <PageSkeleton><StackSkeleton cards={2} /></PageSkeleton>
}
