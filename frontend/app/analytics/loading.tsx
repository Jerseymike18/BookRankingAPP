import { PageSkeleton, Skeleton, SkeletonChart } from "@/components/Skeleton";

export default function Loading() {
  return (
    <PageSkeleton title="Taste Lab">
      <SkeletonChart h="23rem" />
      <div aria-hidden className="flex flex-wrap gap-2 my-4">
        {[5, 8, 6].map(w => <Skeleton key={w} w={w + "rem"} h="2.75rem" radius="9999px" />)}
      </div>
      <SkeletonChart h="12rem" />
    </PageSkeleton>
  );
}
