import { PageSkeleton, Skeleton, SkeletonCover, SkeletonPodium, SkeletonStatCards } from "@/components/Skeleton";

export default function Loading() {
  return (
    <PageSkeleton title="Your year in books" subtitle={false}>
      <SkeletonStatCards count={4} cols="grid-cols-2 lg:grid-cols-4" />
      <Skeleton h="1.2rem" w="12rem" className="mt-10 mb-3" />
      <div aria-hidden className="review-mosaic">
        {Array.from({ length: 24 }, (_, i) => <SkeletonCover key={i} className="w-full" />)}
      </div>
      <Skeleton h="1.2rem" w="9rem" className="mt-10 mb-3" />
      <SkeletonPodium />
    </PageSkeleton>
  );
}
