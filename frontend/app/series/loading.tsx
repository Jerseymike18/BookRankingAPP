import { PageSkeleton, SkeletonToggle, SkeletonBookList } from "@/components/Skeleton";

// Rankings / Tiers sub-tabs, then the series podium and rows (fanned covers).
export default function Loading() {
  return (
    <PageSkeleton kicker title="Series" subtitle={false} toggle="above">
      <SkeletonToggle tabs={2} />
      <SkeletonBookList rows={6} podium stack />
    </PageSkeleton>
  );
}
