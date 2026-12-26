import { PageSkeleton, SkeletonPanel } from "@/components/Skeleton";

export default function Loading() {
  return (
    <PageSkeleton
      title="Import your library"
      subtitle="Upload your Goodreads or StoryGraph export so you only have to rank your books — not re-enter every one's metadata."
    >
      <SkeletonPanel lines={4} />
    </PageSkeleton>
  );
}
