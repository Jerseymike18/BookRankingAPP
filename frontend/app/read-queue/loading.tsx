import { PageSkeleton, SkeletonList } from "@/components/Skeleton";

// Four fetches gate this page (fiction + nonfiction read-queue and ordered
// queue), and the to-read list is usually the longest payload in the app.
// Shape matches the page: type toggle, heading, the mood-scored list. (The
// ordered queue is its own page now — app/queue.)
export default function Loading() {
  return (
    <PageSkeleton title="To-Read" toggle="above">
      <SkeletonList rows={8} />
    </PageSkeleton>
  );
}
