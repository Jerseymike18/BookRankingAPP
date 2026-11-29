import { PageSkeleton, SkeletonStatCards, SkeletonTable } from "@/components/Skeleton";

export default function Loading() {
  return (
    <div>
      <PageSkeleton
        title="Series Breakdown"
      >
        <SkeletonStatCards count={4} />
        <div className="mt-6">
          <SkeletonTable rows={10} cols={9} />
        </div>
      </PageSkeleton>
    </div>
  );
}
