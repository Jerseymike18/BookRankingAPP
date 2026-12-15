import { PageSkeleton, Skeleton } from "@/components/Skeleton";

export default function Loading() {
  return (
    <PageSkeleton title="Wrapped" subtitle={false}>
      <Skeleton h="22rem" radius="1.5rem" className="mb-4" />
      <Skeleton h="16rem" radius="1.5rem" />
    </PageSkeleton>
  );
}
