import { PageSkeleton, SkeletonBookList } from "@/components/Skeleton";

// Up Next: type toggle, heading, the ordered queue cards.
export default function Loading() {
  return (
    <PageSkeleton kicker title="Up Next" subtitle="The order you'll read in — drag to reorder." toggle="above">
      <SkeletonBookList rows={6} picker={false} />
    </PageSkeleton>
  );
}
