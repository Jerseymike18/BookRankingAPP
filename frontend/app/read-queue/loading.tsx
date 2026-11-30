import { PageSkeleton, Skeleton, SkeletonBookList } from "@/components/Skeleton";

// Four fetches gate this page (fiction + nonfiction read-queue and ordered
// queue), and the to-read list is usually the longest payload in the app.
// Shape matches the page: type toggle, heading, the mood box, then the book
// cards. (The ordered queue is its own page now — app/queue.)
export default function Loading() {
  return (
    <PageSkeleton
      kicker
      title="To-Read"
      subtitle="Everything you've predicted, scored for your mood."
      toggle="above"
    >
      <Skeleton h="3.25rem" radius="0.75rem" className="mb-5" />
      <SkeletonBookList rows={8} />
    </PageSkeleton>
  );
}
