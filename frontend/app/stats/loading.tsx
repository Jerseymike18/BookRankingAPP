import { PageSkeleton, Skeleton, SkeletonStatCards } from "@/components/Skeleton";

// /stats fetches its payloads (fiction + nonfiction books, combined stats)
// before it can render, so the shell shows the page's shape — the year at a
// glance (four numbers), then the books-per-year chart.
const card = { background: "var(--color-surface)", boxShadow: "var(--shadow-card)" } as const;

export default function Loading() {
  return (
    <PageSkeleton title="Stats" subtitle={false}>
      <Skeleton h="1rem" w="9rem" className="mb-3" />
      <div className="mb-8"><SkeletonStatCards /></div>
      <div aria-hidden className="rounded-2xl p-4 sm:p-5 mb-8" style={card}>
        <Skeleton h="0.7rem" w="6rem" />
        <Skeleton h="2.75rem" w="4rem" className="mt-2 mb-4" />
        <Skeleton h="10rem" radius="0.5rem" />
      </div>
    </PageSkeleton>
  );
}
