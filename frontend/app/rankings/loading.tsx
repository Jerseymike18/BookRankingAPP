import { PageSkeleton, SkeletonBookList } from "@/components/Skeleton";

// /rankings fetches both tracks, the combined leaderboard and the tiers before
// it can render, so the shell shows the page's shape: the shelf title, then
// the top-three podium and the book cards.
export default function Loading() {
  return (
    <PageSkeleton kicker title="Rankings" subtitle={false}>
      <SkeletonBookList rows={8} podium />
    </PageSkeleton>
  );
}
