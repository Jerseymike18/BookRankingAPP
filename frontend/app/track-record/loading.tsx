import { PageSkeleton, SkeletonStatCards, SkeletonTable } from "@/components/Skeleton";

export default function Loading() {
  return (
    <div>
      <PageSkeleton
        title="Track Record"
      >
        <SkeletonStatCards count={4} />
        <div className="mt-6">
          <SkeletonTable rows={8} cols={6} />
        </div>
      </PageSkeleton>
    </div>
  );
}
