import { PageSkeleton, Skeleton, SkeletonBookList, SkeletonReadingStatus, SkeletonToggle } from "@/components/Skeleton";

// /stats fetches its payloads (fiction + nonfiction books, combined stats,
// tiers, reading status) before it can render, so the shell shows the page's
// shape — the Reading panel (last / current / next), the books-per-year chart, then the Rankings it filters: type toggle,
// the top-three podium, the sort picker and the book cards.
const card = { background: "var(--color-surface)", boxShadow: "var(--shadow-card)" } as const;

export default function Loading() {
  return (
    <PageSkeleton title="Stats" subtitle={false}>
      <SkeletonReadingStatus />
      <div aria-hidden className="rounded-2xl p-4 sm:p-5 mb-8" style={card}>
        <Skeleton h="0.7rem" w="6rem" />
        <Skeleton h="2.75rem" w="4rem" className="mt-2 mb-4" />
        <Skeleton h="10rem" radius="0.5rem" />
      </div>
      <SkeletonToggle tabs={3} />
      <SkeletonBookList rows={6} podium />
    </PageSkeleton>
  );
}
