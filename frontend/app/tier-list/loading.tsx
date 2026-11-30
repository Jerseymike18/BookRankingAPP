import { PageSkeleton, SkeletonTierWall } from "@/components/Skeleton";

// The heaviest read on the site: one /api/tiers call per track plus one per
// year the reader has, so the cover wall gets a real placeholder — each tier's
// own colour block with jacket shapes where the covers will land.
export default function Loading() {
  return (
    <PageSkeleton kicker title="Tier List" subtitle={false} toggle="above">
      <SkeletonTierWall />
    </PageSkeleton>
  );
}
