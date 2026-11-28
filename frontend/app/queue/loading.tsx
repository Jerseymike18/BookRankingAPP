import { PageSkeleton, SkeletonList } from "@/components/Skeleton";

// Up Next: type toggle, heading, the ordered queue cards.
export default function Loading() {
  return (
    <PageSkeleton title="Up Next" toggle="above">
      <SkeletonList rows={6} />
    </PageSkeleton>
  );
}
