import { PageSkeleton, SkeletonBookList } from "@/components/Skeleton";

export default function Loading() {
  return (
    <PageSkeleton title="Leaderboards">
      <SkeletonBookList />
    </PageSkeleton>
  );
}
