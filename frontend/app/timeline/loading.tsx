import { PageSkeleton, Skeleton, SkeletonTable, SkeletonYearCards } from "@/components/Skeleton";

// Year cards (best book + that year's covers) lead, then the By-year table.
export default function Loading() {
  return (
    <PageSkeleton kicker title="Reading History" subtitle={false} toggle="above">
      <SkeletonYearCards years={2} />
      <Skeleton h="1.2rem" w="6rem" className="mb-4" />
      <SkeletonTable rows={4} cols={6} />
    </PageSkeleton>
  );
}
