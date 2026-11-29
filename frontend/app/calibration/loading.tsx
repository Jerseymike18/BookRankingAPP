import { PageSkeleton, SkeletonStatCards, SkeletonPanel } from "@/components/Skeleton";

export default function Loading() {
  return (
    <div>
      <PageSkeleton
        title="Model Calibration"
      >
        <SkeletonStatCards count={4} />
        <div className="mt-6 space-y-4">
          <SkeletonPanel lines={3} />
          <SkeletonPanel lines={5} />
        </div>
      </PageSkeleton>
    </div>
  );
}
